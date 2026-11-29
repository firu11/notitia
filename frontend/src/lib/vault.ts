import { openDB } from 'idb';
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

const additionalData = new TextEncoder().encode('notes-v1');

// withVault runs operation with exclusive access to the encrypted IndexedDB snapshot
export async function withVault<T>(operation: (vault: Vault) => Promise<T>): Promise<T> {
  if (!globalThis.crypto?.subtle || !navigator.locks) {
    throw new Error('Offline storage requires HTTPS (or localhost) and a browser with Web Locks support.');
  }
  return navigator.locks.request('notes-vault', async () => {
    const db = await openDB('notes-encrypted-v1', 1, {
      upgrade: (db) => {
        db.createObjectStore('vault');
      },
    });
    try {
      let key: CryptoKey | undefined = await db.get('vault', 'key');
      return await operation({
        async read() {
          const envelope: Envelope | undefined = await db.get('vault', 'workspace');
          if (!envelope) return null;
          if (!key) throw new Error('The offline encryption key is missing. Do not clear browser data if you have unsynced notes.');
          const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: envelope.iv, additionalData }, key, envelope.data);
          return JSON.parse(new TextDecoder().decode(plain));
        },
        async write(state) {
          if (!key) {
            key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
            await db.put('vault', key, 'key');
          }
          const iv = crypto.getRandomValues(new Uint8Array(12));
          const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, new TextEncoder().encode(JSON.stringify(state)));
          await db.put('vault', { iv, data } satisfies Envelope, 'workspace');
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
