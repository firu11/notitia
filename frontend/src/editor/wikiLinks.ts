import { insertCompletionText, type CompletionContext } from '@codemirror/autocomplete';
import { Facet } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { GFM, parser, type MarkdownConfig } from '@lezer/markdown';
import { name } from '../lib/pages';
import { frontmatter } from './frontmatter';

interface PageLinks {
  paths: ReadonlySet<string>;
  open: (path: string) => void;
}

// pageLinks tells the editor which pages exist and how to open one
export const pageLinks = Facet.define<PageLinks, PageLinks>({
  combine: (values) => values[0] ?? { paths: new Set(), open: () => {} },
});

// linkPath maps the target of [[Projects/Idea]] to Projects/Idea.md
export const linkPath = (target: string) => `${target.trim().replace(/\.md$/, '')}.md`;

// wikiLinks parses SilverBullet-style [[Page]] links
export const wikiLinks: MarkdownConfig = {
  defineNodes: ['WikiLink', 'WikiLinkMark'],
  parseInline: [
    {
      name: 'WikiLink',
      before: 'Link',
      parse(cx, next, pos) {
        if (next !== 91 || cx.char(pos + 1) !== 91) return -1;
        const match = /^\[\[[^[\]\n]+\]\]/.exec(cx.slice(pos, cx.end));
        if (!match) return -1;
        const end = pos + match[0].length;
        return cx.addElement(cx.elt('WikiLink', pos, end, [cx.elt('WikiLinkMark', pos, pos + 2), cx.elt('WikiLinkMark', end - 2, end)]));
      },
    },
  ],
};

// completePages suggests page names after [[ and closes the link
export function completePages(context: CompletionContext) {
  const typed = context.matchBefore(/\[\[[^[\]\n]*/);
  if (!typed) return null;
  return {
    from: typed.from + 2,
    options: [...context.state.facet(pageLinks).paths].map((path) => ({
      label: name(path),
      apply: (view: EditorView, _: unknown, from: number, to: number) => {
        const close = view.state.sliceDoc(to, to + 2) === ']]' ? '' : ']]';
        view.dispatch(insertCompletionText(view.state, name(path) + close, from, to));
      },
    })),
    validFor: /^[^[\]\n]*$/,
  };
}

const links = parser.configure([GFM, frontmatter, wikiLinks]);

// renameLinks points [[links]] at moved pages, leaving code untouched
export function renameLinks(content: string, moves: Map<string, string>) {
  let result = '';
  let last = 0;
  links.parse(content).iterate({
    enter(node) {
      if (node.name !== 'WikiLink') return;
      const moved = moves.get(linkPath(content.slice(node.from + 2, node.to - 2)));
      if (!moved) return;
      result += `${content.slice(last, node.from)}[[${name(moved)}]]`;
      last = node.to;
    },
  });
  return result + content.slice(last);
}
