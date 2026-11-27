import type { Page } from '../api/types'
import { APIError, request } from './http'
import type { LocalPage, Workspace } from './vault'

export async function synchronize(state: Workspace): Promise<string[]> {
  const remote = await request<Page[]>('pages')
  const messages: string[] = []
  const byPath = new Map(remote.map(page => [page.path, page]))
  for (const page of [...state.pages]) {
    if (!page.dirty) continue
    const server = byPath.get(page.path)
    if (page.deleted) {
      if (server && server.revision !== page.revision) {
        messages.push(`“${page.path}” changed elsewhere. Its deletion was cancelled.`)
      } else if (server) {
        await request('pages?' + new URLSearchParams({ path: page.path, revision: page.revision }), { method: 'DELETE' })
      }
      continue
    }
    if (server?.content === page.content) continue
    if ((server?.revision ?? '') !== page.revision) {
      const original = page.path
      const copy: LocalPage = {
        path: `${original.slice(0, -3)} (conflict ${crypto.randomUUID()}).md`,
        content: page.content, revision: '', dirty: true,
      }
      // persist the copy in the caller's finally block even if this request fails
      state.pages.push(copy)
      page.dirty = false
      messages.push(`Both versions kept: your edits to “${original}” are in a conflict copy.`)
      const saved = await request<Page>('pages', { method: 'PUT', body: JSON.stringify(copyPayload(copy)) })
      Object.assign(copy, saved, { dirty: false })
      continue
    }
    try {
      const saved = await request<Page>('pages', { method: 'PUT', body: JSON.stringify(copyPayload(page)) })
      Object.assign(page, saved, { dirty: false })
    } catch (error) {
      if (error instanceof APIError && error.status === 409) {
        throw new Error('A page changed during sync. Your edits are safe locally; sync again to keep both versions.')
      }
      throw error
    }
  }
  const latest = await request<Page[]>('pages')
  state.pages = latest
  return messages
}

function copyPayload(page: LocalPage) {
  return { path: page.path, content: page.content, revision: page.revision }
}
