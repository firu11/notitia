import { syntaxTree } from '@codemirror/language';
import { EditorState, StateField, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { linkPath, pageLinks } from './wikiLinks';

class Bullet extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'md-bullet';
    span.textContent = '▪';
    span.ariaHidden = 'true';
    return span;
  }
}

class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
  ) {
    super();
  }
  eq(other: ImageWidget) {
    return this.src === other.src && this.alt === other.alt;
  }
  toDOM() {
    const img = document.createElement('img');
    img.className = 'md-image';
    img.src = this.src;
    img.alt = this.alt;
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    return img;
  }
}

class Checkbox extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly from: number,
  ) {
    super();
  }
  eq(other: Checkbox) {
    return this.checked === other.checked && this.from === other.from;
  }
  toDOM(view: EditorView) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'md-checkbox';
    input.checked = this.checked;
    input.disabled = view.state.readOnly;
    input.ariaLabel = 'Toggle task';
    input.addEventListener('change', () =>
      view.dispatch({
        changes: { from: this.from, to: this.from + 3, insert: input.checked ? '[x]' : '[ ]' },
      }),
    );
    return input;
  }
  ignoreEvent() {
    return true;
  }
}

const syntax = Decoration.mark({ class: 'md-syntax' });
const hidden = Decoration.replace({});
const bullet = Decoration.replace({ widget: new Bullet() });
const listMarker = Decoration.mark({ class: 'md-list-marker' });
const activeListMarker = Decoration.mark({ class: 'md-list-marker md-syntax' });
const headingMarker = Decoration.mark({ class: 'md-heading-marker' });
const hiddenHeadingMarker = Decoration.mark({ class: 'md-heading-marker md-marker-hidden' });
const codeLine = Decoration.line({ class: 'md-code-line' });
const codeFirstLine = Decoration.line({ class: 'md-code-line md-code-first' });
const codeLastLine = Decoration.line({ class: 'md-code-line md-code-last' });
const codeOnlyLine = Decoration.line({ class: 'md-code-line md-code-first md-code-last' });
const taskCheck = Decoration.mark({ class: 'md-task-check' });
const underline = Decoration.mark({ class: 'md-underline' });
const missingPage = Decoration.mark({ class: 'md-link md-link-missing' });
const ruleLine = Decoration.line({ class: 'md-rule-line' });
const headingLines = [1, 2, 3, 4, 5, 6].map((level) => Decoration.line({ class: `md-heading md-h${level}` }));

const styles: Record<string, Decoration> = {
  StrongEmphasis: Decoration.mark({ class: 'md-strong' }),
  Emphasis: Decoration.mark({ class: 'md-em' }),
  Strikethrough: Decoration.mark({ class: 'md-strike' }),
  InlineCode: Decoration.mark({ class: 'md-inline-code' }),
  Blockquote: Decoration.mark({ class: 'md-quote' }),
};
const marks = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark', 'QuoteMark', 'CodeInfo', 'WikiLinkMark']);
const linkPattern = /^!?\[([^\]]*)\]\((\S+?)(?:\s+"[^"]*")?\)$/;

// columns is the rendered width of a list prefix; a hidden quote mark takes none
function columns(text: string, hideQuotes: boolean, tabSize: number) {
  let col = 0;
  for (const ch of text) {
    if (hideQuotes && ch === '>') continue;
    col += ch === '\t' ? tabSize - (col % tabSize) : 1;
  }
  return col;
}

// itemTextAt is the first character of a list item's text, past its marker and checkbox
function itemTextAt(doc: EditorState['doc'], item: SyntaxNode) {
  const mark = item.firstChild;
  if (!mark || mark.name !== 'ListMark') return item.from;
  const lineEnd = doc.lineAt(mark.from).to;
  const task = item.getChild('Task')?.getChild('TaskMarker');
  if (task) return task.to + /^[ \t]*/.exec(doc.sliceString(task.to, lineEnd))![0].length;
  const para = item.getChild('Paragraph');
  if (para && para.from <= lineEnd) return para.from;
  return mark.to < lineEnd && doc.sliceString(mark.to, mark.to + 1) === ' ' ? mark.to + 1 : mark.to;
}

// safeURL returns an absolute URL for allowed protocols, or an empty string
function safeURL(value: string, protocols: string[]) {
  const url = URL.parse(value, location.origin);
  return url && protocols.includes(url.protocol) ? url.href : '';
}

// decorations renders Markdown formatting, revealing syntax of elements touched by the selection
function decorations(state: EditorState): DecorationSet {
  const { doc, selection } = state;
  const ranges: Range<Decoration>[] = [];
  const hangs = new Map<number, number>();
  const codeLines = new Set<number>();
  const tabSize = state.facet(EditorState.tabSize);
  const add = (decoration: Decoration, from: number, to = from) => ranges.push(decoration.range(from, to));
  // block syntax shows on touched lines, inline syntax only while the selection touches its element
  const active = (from: number, to: number) => selection.ranges.some((r) => from <= doc.lineAt(r.to).to && to >= doc.lineAt(r.from).from);
  const inside = (from: number, to: number) => selection.ranges.some((r) => from <= r.to && to >= r.from);
  const markup = (from: number, to: number, visible: boolean) => {
    if (to > from) add(visible ? syntax : hidden, from, to);
  };

  // ponytail: rebuilds the whole document; switch to visible ranges if large notes get slow
  syntaxTree(state).iterate({
    enter({ name, from, to, node }) {
      const current = inside(from, to);
      if (name === 'ListItem') {
        const marker = doc.lineAt(from);
        const last = doc.lineAt(to > from ? to - 1 : from);
        const textAt = itemTextAt(doc, node);
        for (let n = marker.number; n <= last.number; n++) {
          const line = doc.line(n);
          const prefix = n === marker.number ? doc.sliceString(line.from, textAt) : /^[ \t>]*/.exec(line.text)![0];
          hangs.set(line.from, columns(prefix, !active(line.from, line.to), tabSize));
        }
        return;
      }
      const heading = /^(ATX|Setext)Heading(\d)$/.exec(name);
      if (heading) {
        // an ATX heading with no text yet stays plain so typing "# " does not jump into the gutter
        if (heading[1] === 'ATX' && /^#+\s*$/.test(doc.sliceString(from, to))) return false;
        add(headingLines[Number(heading[2]) - 1], doc.lineAt(from).from);
        const hashes = heading[1] === 'ATX' && /^#+[ \t]+/.exec(doc.sliceString(from, to));
        if (hashes) add(current ? headingMarker : hiddenHeadingMarker, from, from + hashes[0].length);
        return;
      }
      const style = styles[name];
      if (style) add(style, from, to);
      if (marks.has(name)) {
        const parent = node.parent;
        if (parent?.name === 'FencedCode') markup(from, to, active(parent.from, parent.to));
        else if (name === 'QuoteMark' || !parent) markup(from, to, active(from, to));
        else markup(from, to, inside(parent.from, parent.to));
        return;
      }

      switch (name) {
        case 'Frontmatter':
        case 'FencedCode':
        case 'CodeBlock': {
          const first = doc.lineAt(from).number;
          const last = doc.lineAt(to).number;
          for (let n = first; n <= last; n++) {
            const line = doc.line(n);
            codeLines.add(line.from);
            add(first === last ? codeOnlyLine : n === first ? codeFirstLine : n === last ? codeLastLine : codeLine, line.from);
          }
          return;
        }
        case 'FrontmatterMark':
          add(syntax, from, to);
          return;
        case 'HeaderMark':
          // leading ATX hashes are handled with the heading
          if (from !== node.parent?.from || node.parent.name.startsWith('Setext')) markup(from, to, active(from, to));
          return false;
        case 'ListMark':
          if (!current && /^[-+*]$/.test(doc.sliceString(from, to))) add(bullet, from, to);
          else add(current ? activeListMarker : listMarker, from, to);
          return;
        case 'TaskMarker': {
          const checked = doc.sliceString(from, to) !== '[ ]';
          if (!current) add(Decoration.replace({ widget: new Checkbox(checked, from) }), from, to);
          else if (!checked) markup(from, to, true);
          else {
            add(syntax, from, from + 1);
            add(taskCheck, from + 1, to - 1);
            add(syntax, to - 1, to);
          }
          return;
        }
        case 'HorizontalRule':
          add(ruleLine, doc.lineAt(from).from);
          markup(from, to, active(from, to));
          return false;
        case 'HTMLTag': {
          // Markdown has no underline syntax, so render <u> up to its closing tag
          if (doc.sliceString(from, to).toLowerCase() !== '<u>') return;
          let close = node.nextSibling;
          while (close && !(close.name === 'HTMLTag' && doc.sliceString(close.from, close.to).toLowerCase() === '</u>')) close = close.nextSibling;
          if (!close) return;
          const visible = inside(from, close.to);
          markup(from, to, visible);
          markup(close.from, close.to, visible);
          if (close.from > to) add(underline, to, close.from);
          return;
        }
        case 'Image': {
          const match = linkPattern.exec(doc.sliceString(from, to));
          const src = match && safeURL(match[2], ['http:', 'https:']);
          if (!src) return;
          const widget = new ImageWidget(src, match[1]);
          if (!current) {
            add(Decoration.replace({ widget }), from, to);
            return false;
          }
          markup(from, to, true);
          add(Decoration.widget({ widget, side: 1 }), to);
          return false;
        }
        case 'Link': {
          const match = linkPattern.exec(doc.sliceString(from, to));
          const href = match && safeURL(match[2], ['http:', 'https:', 'mailto:']);
          if (!href) return;
          const end = from + 1 + match[1].length;
          markup(from, from + 1, current);
          markup(end, to, current);
          // mark decorations may not be empty, and throwing here would drop the keystroke
          if (end > from + 1) add(Decoration.mark({ class: 'md-link', attributes: { 'data-href': href } }), from + 1, end);
          return;
        }
        case 'WikiLink': {
          // links to missing pages stay dimmed and do nothing
          const path = linkPath(doc.sliceString(from + 2, to - 2));
          const exists = state.facet(pageLinks).paths.has(path);
          add(exists ? Decoration.mark({ class: 'md-link', attributes: { 'data-page': path } }) : missingPage, from + 2, to - 2);
          return;
        }
        case 'URL': {
          // bare and <angle> autolinks; link destinations are handled with the link
          if (node.parent?.name === 'Link') return;
          const text = doc.sliceString(from, to);
          const value = /^www\./i.test(text) ? `https://${text}` : !text.includes(':') && text.includes('@') ? `mailto:${text}` : text;
          const href = safeURL(value, ['http:', 'https:', 'mailto:']);
          if (href) add(Decoration.mark({ class: 'md-link', attributes: { 'data-href': href } }), from, to);
        }
      }
    },
  });
  // wrapped list lines hang under the text, not the marker; code lines keep their own padding
  for (const [from, cols] of hangs) {
    if (cols && !codeLines.has(from)) add(Decoration.line({ attributes: { style: `--list-indent:${cols}ch` } }), from);
  }
  return Decoration.set(ranges, true);
}

// showPointer marks links clickable only while the open modifier is held
function showPointer(event: MouseEvent | KeyboardEvent, view: EditorView) {
  view.dom.classList.toggle('md-open-links', event.metaKey || event.ctrlKey);
}

export const livePreview = [
  StateField.define<DecorationSet>({
    create: decorations,
    update: (value, tr) => (tr.docChanged || tr.selection || tr.reconfigured ? decorations(tr.state) : value),
    provide: (field) => EditorView.decorations.from(field),
  }),
  EditorView.domEventHandlers({
    mousemove: showPointer,
    keydown: showPointer,
    keyup: showPointer,
    click(event, view) {
      const link = (event.target as HTMLElement).closest<HTMLElement>('[data-href], [data-page]');
      if (!link || !(event.metaKey || event.ctrlKey)) return false;
      if (link.dataset.page) view.state.facet(pageLinks).open(link.dataset.page);
      else window.open(link.dataset.href, '_blank', 'noopener,noreferrer');
      event.preventDefault();
      return true;
    },
  }),
];
