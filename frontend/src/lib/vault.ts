import { deleteDB, openDB, type IDBPDatabase } from 'idb';
import type { LocalPage } from './pages';

export interface Workspace {
  pages: LocalPage[];
}

export interface Vault {
  read(): Promise<Workspace | null>;
  write(state: Workspace): Promise<void>;
  clear(): Promise<void>;
}

interface Envelope {
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
}

const additionalData = new TextEncoder().encode('notitia-v1');

// withVault runs operation with exclusive access to the encrypted IndexedDB snapshot
export async function withVault<T>(operation: (vault: Vault) => Promise<T>): Promise<T> {
  if (!globalThis.crypto?.subtle || !navigator.locks) {
    throw new Error('Offline storage requires HTTPS (or localhost) and a browser with Web Locks support.');
  }
  return navigator.locks.request('notitia-vault', async () => {
    const db = await openDB('notitia-encrypted-v1', 1, {
      upgrade: (db) => {
        db.createObjectStore('vault');
      },
    });
    try {
      let key: CryptoKey | undefined = (await db.get('vault', 'key')) ?? (await migrate(db));
      return await operation({
        async read() {
          const envelope: Envelope | undefined = await db.get('vault', 'workspace');
          if (!envelope) return null;
          if (!key) throw new Error('The offline encryption key is missing. Do not clear browser data if you have unsynced notes.');
          return JSON.parse(await open(key, envelope, additionalData));
        },
        async write(state) {
          if (!key) {
            key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
            await db.put('vault', key, 'key');
          }
          await db.put('vault', await seal(key, JSON.stringify(state)), 'workspace');
        },
        async clear() {
          await db.clear('vault');
        },
      });
    } finally {
      db.close();
    }
  });
}

// migrate moves the snapshot from the database used before the rename to Notitia,
// deleting the old one only after the new one holds everything
async function migrate(db: IDBPDatabase): Promise<CryptoKey | undefined> {
  const legacy = 'notes-encrypted-v1';
  if (!(await indexedDB.databases()).some((info) => info.name === legacy)) return undefined;
  return navigator.locks.request('notes-vault', async () => {
    const old = await openDB(legacy);
    let key: CryptoKey | undefined;
    try {
      if (old.objectStoreNames.contains('vault')) {
        key = await old.get('vault', 'key');
        const envelope: Envelope | undefined = await old.get('vault', 'workspace');
        const moved = key && envelope && (await seal(key, await open(key, envelope, new TextEncoder().encode('notes-v1'))));
        // crypto must finish first: awaiting it would commit the transaction early
        const tx = db.transaction('vault', 'readwrite');
        if (key) tx.store.put(key, 'key');
        if (moved) tx.store.put(moved, 'workspace');
        await tx.done;
      }
    } finally {
      old.close();
    }
    await deleteDB(legacy);
    return key;
  });
}

async function seal(key: CryptoKey, text: string): Promise<Envelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, new TextEncoder().encode(text));
  return { iv, data };
}

async function open(key: CryptoKey, envelope: Envelope, aad: Uint8Array<ArrayBuffer>): Promise<string> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: envelope.iv, additionalData: aad }, key, envelope.data);
  return new TextDecoder().decode(plain);
}
