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
  // the name field hides .md, so a typed one is not doubled
  const page = input.trim().replace(/\.md$/, '');
  if (page.length > 509 || /[\\\0\r\n]/.test(page) || page.split('/').some((p) => !p || p.trim() !== p || p.startsWith('.'))) {
    throw new Error('Use a relative path such as Projects/Idea, without hidden or empty folders.');
  }
  return `${page}.md`;
}

// pageURL maps school.md to /school.md and the index to /
export const pageURL = (path: string) => (path === INDEX ? '/' : '/' + path.split('/').map(encodeURIComponent).join('/'));

// urlPage maps /school.md to school.md and / to the index; old links without .md still work
export function urlPage(pathname: string) {
  try {
    const page = decodeURIComponent(pathname.slice(1));
    return !page ? INDEX : page.endsWith('.md') ? page : `${page}.md`;
  } catch {
    return '';
  }
}

// splitShare separates a page's share ID from its content, dropping frontmatter that only held the ID
export function splitShare(content: string): [id: string, rest: string] {
  const match = /^---(\r?\n)([^]*?)\1---\1/.exec(content);
  const line = match && /^share:(.*)(\r?\n)?/m.exec(match[2]);
  if (!match || !line) return ['', content];
  const [frontmatter, nl, block] = match;
  const meta = (block.slice(0, line.index) + block.slice(line.index + line[0].length)).replace(/\r?\n$/, '');
  const body = content.slice(frontmatter.length);
  return [line[1].trim().replace(/^['"]+|['"]+$/g, ''), meta ? `---${nl}${meta}${nl}---${nl}${body}` : body];
}

// shareID returns a page's public link ID, mirroring the server rule that short IDs are not shared
export function shareID(content: string) {
  const [id] = splitShare(content);
  return id.length >= 16 ? id : '';
}

// withShare puts a share ID first in a page's frontmatter, which must not already have one
export function withShare(content: string, id = crypto.randomUUID().replaceAll('-', '')) {
  const line = `share: ${id}`;
  return /^---(\r?\n)[^]*?\1---\1/.test(content) ? content.replace(/^---(\r?\n)/, `---$1${line}$1`) : `---\n${line}\n---\n${content}`;
}
