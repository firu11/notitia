import type { Page } from '../api/types'

// LocalPage is a page in the browser vault; dirty pages have unsynced changes
export interface LocalPage extends Page {
  dirty?: boolean
  deleted?: boolean
}

// name returns the path without the .md extension
export const name = (path: string) => path.slice(0, -3)

export const conflictCopy = (page: LocalPage): LocalPage => ({
  path: `${name(page.path)} (conflict ${crypto.randomUUID()}).md`,
  content: page.content,
  revision: '',
  dirty: true,
})

// toPath turns a user-typed name into a page path, mirroring the server rules
export function toPath(input: string) {
  const path = `${input.trim()}.md`
  const parts = path.split('/')
  if (path === '.md' || path.length > 512 || /[\\\0\r\n]/.test(path) || parts.some(p => !p || p.startsWith('.') || p.trim() !== p)) {
    throw new Error('Use a relative path such as Projects/Idea, without hidden or parent directories.')
  }
  return path
}

// pageURL maps school.md to /school
export const pageURL = (path: string) => '/' + name(path).split('/').map(encodeURIComponent).join('/')

// urlPage maps /school to school.md, or '' for the root URL
export function urlPage(pathname: string) {
  try {
    const page = decodeURIComponent(pathname.slice(1))
    return page && `${page}.md`
  } catch {
    return ''
  }
}
