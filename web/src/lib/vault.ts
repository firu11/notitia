import { openDB } from 'idb'
import type { Page } from '../api/types'

export interface LocalPage extends Page {
  dirty?: boolean
  deleted?: boolean
}
export interface Workspace {
  pages: LocalPage[]
}
interface Envelope { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer }

const database = () => openDB('notes-encrypted-v1', 1, {
  upgrade(db) { db.createObjectStore('vault') },
})

// ponytail: encrypt one snapshot; use per-page records if a large workspace makes this slow
export async function withVault<T>(operation: (vault: {
  read: () => Promise<Workspace | null>
  write: (state: Workspace) => Promise<void>
  clear: () => Promise<void>
}) => Promise<T>): Promise<T> {
  if (!globalThis.crypto?.subtle || !navigator.locks) {
    throw new Error('Offline storage requires HTTPS (or localhost) and a browser with Web Locks support.')
  }
  return navigator.locks.request('notes-vault', async () => {
    const db = await database()
    try {
      let key = await db.get('vault', 'key') as CryptoKey | undefined
      return await operation({
        async read() {
          const envelope = await db.get('vault', 'workspace') as Envelope | undefined
          if (!envelope) return null
          if (!key) throw new Error('The offline encryption key is missing. Do not clear browser data if you have unsynced notes.')
          const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: envelope.iv, additionalData: new TextEncoder().encode('notes-v1') }, key, envelope.data)
          return JSON.parse(new TextDecoder().decode(plain)) as Workspace
        },
        async write(state) {
          if (!key) {
            key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
            await db.put('vault', key, 'key')
          }
          const iv = crypto.getRandomValues(new Uint8Array(12))
          const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode('notes-v1') }, key, new TextEncoder().encode(JSON.stringify(state)))
          await db.put('vault', { iv, data }, 'workspace')
        },
        async clear() { await db.clear('vault') },
      })
    } finally { db.close() }
  })
}
