import { beforeEach, expect, test, vi } from 'vitest'
import type { Page } from '../api/types'
import { request, APIError } from './http'
import { synchronize } from './sync'
import type { Workspace } from './vault'

vi.mock('./http', async importOriginal => {
  const actual = await importOriginal<typeof import('./http')>()
  return { ...actual, request: vi.fn() }
})
let disk: Page[]

beforeEach(() => {
  disk = [{ path: 'hello.md', content: 'server', revision: 'base' }]
  vi.mocked(request).mockImplementation(async (path, init) => {
    if (!init) return structuredClone(disk) as never
    if (init.method === 'DELETE') {
      const name = new URLSearchParams(path.split('?')[1]).get('path')
      disk = disk.filter(page => page.path !== name)
      return {} as never
    }
    const input = JSON.parse(String(init.body)) as Page
    const existing = disk.find(page => page.path === input.path)
    if ((existing?.revision ?? '') !== input.revision) throw new APIError(409, 'conflict')
    const saved = { ...input, revision: crypto.randomUUID() }
    disk = [...disk.filter(page => page.path !== input.path), saved]
    return saved as never
  })
})

test('syncs offline edits and picks up new disk files', async () => {
  const state: Workspace = { pages: [{ path: 'hello.md', content: 'offline edit', revision: 'base', dirty: true }] }
  disk.push({ path: 'folder/new.md', content: 'external', revision: 'external' })
  expect(await synchronize(state)).toEqual([])
  expect(state.pages.find(page => page.path === 'hello.md')?.content).toBe('offline edit')
  expect(state.pages).toHaveLength(2)
  expect(state.pages.every(page => !page.dirty)).toBe(true)
})

test('keeps both versions when another device changes the same page', async () => {
  const state: Workspace = { pages: [{ path: 'hello.md', content: 'local', revision: 'old', dirty: true }] }
  expect(await synchronize(state)).toHaveLength(1)
  expect(state.pages.find(page => page.path === 'hello.md')?.content).toBe('server')
  expect(state.pages.find(page => page.path.includes('(conflict '))?.content).toBe('local')
})

test('does not resurrect a locally deleted page, or delete an externally changed page', async () => {
  const state: Workspace = { pages: [{ path: 'hello.md', content: 'server', revision: 'base', dirty: true, deleted: true }] }
  await synchronize(state)
  expect(state.pages).toEqual([])
  disk = [{ path: 'hello.md', content: 'new external edit', revision: 'new' }]
  state.pages = [{ path: 'hello.md', content: 'server', revision: 'base', dirty: true, deleted: true }]
  expect(await synchronize(state)).toHaveLength(1)
  expect(state.pages[0].content).toBe('new external edit')
})

test('keeps a conflict copy locally if uploading the copy fails', async () => {
  const state: Workspace = { pages: [{ path: 'hello.md', content: 'local', revision: 'old', dirty: true }] }
  vi.mocked(request).mockImplementation(async (_path, init) => {
    if (init) throw new TypeError('offline')
    return disk as never
  })
  await expect(synchronize(state)).rejects.toThrow('offline')
  expect(state.pages.find(page => page.path.includes('(conflict '))).toMatchObject({ content: 'local', dirty: true })
})

test('leaves edits pending when the server changes between listing and writing', async () => {
  const state: Workspace = { pages: [{ path: 'hello.md', content: 'local', revision: 'base', dirty: true }] }
  vi.mocked(request).mockImplementation(async (_path, init) => {
    if (init) throw new APIError(409, 'conflict')
    return disk as never
  })
  await expect(synchronize(state)).rejects.toThrow('changed during sync')
  expect(state.pages[0]).toMatchObject({ content: 'local', dirty: true })
})
