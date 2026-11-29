import type { Page } from '../api/types';

// LocalPage is a page in the browser vault; dirty pages have unsynced changes
export interface LocalPage extends Page {
  dirty?: boolean;
  deleted?: boolean;
}

// INDEX is the default page, shown at /
export const INDEX = 'index.md';

// name returns the path without the .md extension
export const name = (path: string) => path.slice(0, -3);

export const conflictCopy = (page: LocalPage): LocalPage => ({
  path: `${name(page.path)} (conflict ${crypto.randomUUID()}).md`,
  content: page.content,
  revision: '',
  dirty: true,
});

// toPath turns a user-typed name into a page path, mirroring the server rules
export function toPath(input: string) {
  const page = input.trim();
  if (page.length > 509 || /[.\\\0\r\n]/.test(page) || page.split('/').some((p) => !p || p.trim() !== p)) {
    throw new Error('Use a relative path such as Projects/Idea, without dots or empty folders.');
  }
  return `${page}.md`;
}

// pageURL maps school.md to /school and the index to /
export const pageURL = (path: string) => (path === INDEX ? '/' : '/' + name(path).split('/').map(encodeURIComponent).join('/'));

// urlPage maps /school to school.md and / to the index
export function urlPage(pathname: string) {
  try {
    const page = decodeURIComponent(pathname.slice(1));
    return page ? `${page}.md` : INDEX;
  } catch {
    return '';
  }
}

// splitShare separates a page's share ID from its content, dropping frontmatter that only held the ID
export function splitShare(content: string): [id: string, rest: string] {
  const match = /^---\n([^]*?)\n---\n/.exec(content);
  const line = match && /^share:(.*)\n?/m.exec(match[1]);
  if (!match || !line) return ['', content];
  const meta = (match[1].slice(0, line.index) + match[1].slice(line.index + line[0].length)).replace(/\n$/, '');
  const body = content.slice(match[0].length);
  return [line[1].trim().replace(/^['"]+|['"]+$/g, ''), meta ? `---\n${meta}\n---\n${body}` : body];
}

// shareID returns a page's public link ID, mirroring the server rule that short IDs are not shared
export function shareID(content: string) {
  const [id] = splitShare(content);
  return id.length >= 16 ? id : '';
}

// withShare puts a share ID first in a page's frontmatter, which must not already have one
export function withShare(content: string, id = crypto.randomUUID().replaceAll('-', '')) {
  const line = `share: ${id}`;
  return /^---\n[^]*?\n---\n/.test(content) ? `---\n${line}\n${content.slice(4)}` : `---\n${line}\n---\n${content}`;
}
