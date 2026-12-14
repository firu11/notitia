import { redo, undo } from '@codemirror/commands';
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

// a table's alignment comes from its delimiter row, e.g. |:--|:-:|--:|
function alignments(row: string): string[] {
  return row
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => {
      const c = cell.trim();
      return c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : '';
    });
}

// cells splits a row at its pipes; an empty cell has no node
function cells(row: SyntaxNode) {
  const cells: (SyntaxNode | undefined)[] = [undefined];
  for (let child = row.firstChild; child; child = child.nextSibling) {
    if (child.name === 'TableDelimiter') cells.push(undefined);
    else cells[cells.length - 1] = child;
  }
  if (row.firstChild?.name === 'TableDelimiter') cells.shift();
  if (row.lastChild?.name === 'TableDelimiter') cells.pop();
  return cells;
}

// inline renders a cell's Markdown into parent, dropping syntax marks
function inline(doc: EditorState['doc'], node: SyntaxNode, parent: HTMLElement) {
  let pos = node.from;
  for (let child = node.firstChild; child; child = child.nextSibling) {
    parent.append(doc.sliceString(pos, child.from));
    pos = child.to;
    if (marks.has(child.name) || child.name === 'LinkMark' || (child.name === 'URL' && node.name === 'Link')) continue;
    if (child.name === 'Escape') {
      parent.append(doc.sliceString(child.from + 1, child.to));
      continue;
    }
    const span = document.createElement('span');
    const style = styles[child.name];
    if (style) span.className = style.spec.class;
    if (child.name === 'Link') {
      const match = linkPattern.exec(doc.sliceString(child.from, child.to));
      const href = match && safeURL(match[2], ['http:', 'https:', 'mailto:']);
      if (href) {
        span.className = 'md-link';
        span.dataset.href = href;
      }
    }
    inline(doc, child, span);
    parent.append(span);
  }
  parent.append(doc.sliceString(pos, node.to));
}

const rowsOf = (table: SyntaxNode) => [...table.getChildren('TableHeader'), ...table.getChildren('TableRow')];
// a typed pipe stays inside its cell
const escapePipes = (text: string) => text.replace(/\n/g, ' ').replace(/(?<!\\)\|/g, '\\|').trim();

// tableAt finds the table a widget shows in the current document
function tableAt(view: EditorView, dom: HTMLElement) {
  const line = view.state.doc.lineAt(view.posAtDOM(dom));
  let table: SyntaxNode | undefined;
  syntaxTree(view.state).iterate({
    from: line.from,
    to: line.to,
    enter: (n) => {
      if (table) return false;
      if (n.name === 'Table') table = n.node;
    },
  });
  return table;
}

// cellAt is the position of a DOM cell in the table's Markdown
function cellAt(cell: HTMLTableCellElement) {
  return { row: (cell.parentElement as HTMLTableRowElement).rowIndex, column: cell.cellIndex };
}

// writeCell rewrites the cell's row with new text, keeping cells past the header
function writeCell(view: EditorView, dom: HTMLElement, cell: HTMLTableCellElement) {
  const table = tableAt(view, dom);
  const { row, column } = cellAt(cell);
  const rows = table && rowsOf(table);
  if (!rows?.[row]) return;
  const { doc } = view.state;
  const parts = cells(rows[row]).map((node) => (node ? doc.sliceString(node.from, node.to) : ''));
  while (parts.length < cells(rows[0]).length) parts.push('');
  parts[column] = escapePipes(cell.textContent ?? '');
  view.dispatch({ changes: { from: rows[row].from, to: rows[row].to, insert: `| ${parts.join(' | ')} |` }, userEvent: 'input.type' });
}

// focusAfterRender is the cell to edit once a table with a new row renders
let focusAfterRender: { from: number; row: number; column: number } | undefined;

// addRow appends an empty row and edits its cell in the given column
function addRow(view: EditorView, dom: HTMLElement, column: number) {
  const table = tableAt(view, dom);
  if (!table) return;
  const line = view.state.doc.lineAt(table.to);
  const prefix = /^[ \t>]*/.exec(line.text)![0];
  const columns = cells(rowsOf(table)[0]).length;
  focusAfterRender = { from: table.from, row: rowsOf(table).length, column };
  view.dispatch({ changes: { from: line.to, insert: `\n${prefix}|${'  |'.repeat(columns)}` }, userEvent: 'input' });
}

// source is the Markdown of a cell, or an empty string for a missing cell
function source(view: EditorView, dom: HTMLElement, cell: HTMLTableCellElement) {
  const table = tableAt(view, dom);
  const { row, column } = cellAt(cell);
  const node = table && rowsOf(table)[row] && cells(rowsOf(table)[row])[column];
  return node ? view.state.doc.sliceString(node.from, node.to) : '';
}

// sourceOffset maps a caret offset in a cell's rendered text into its Markdown, which also has syntax marks
function sourceOffset(markdown: string, rendered: string, offset: number) {
  for (let i = 0, j = 0; i < markdown.length && j < rendered.length; i++) {
    if (markdown[i] !== rendered[j]) continue;
    if (j === offset) return i;
    j++;
  }
  return markdown.length;
}

// edit shows a cell's Markdown for editing, with the caret at the clicked point or at the end
function edit(view: EditorView, dom: HTMLElement, cell: HTMLTableCellElement | undefined, x?: number, y?: number) {
  if (!cell) return;
  let offset = Infinity;
  const point = x === undefined ? null : document.caretPositionFromPoint?.(x, y!);
  if (point && cell.contains(point.offsetNode)) {
    const before = document.createRange();
    before.setStart(cell, 0);
    before.setEnd(point.offsetNode, point.offset);
    offset = before.toString().length;
  }
  const rendered = cell.textContent ?? '';
  const text = source(view, dom, cell);
  // focusing first lets the previous cell render before this one shows its Markdown
  cell.focus();
  cell.textContent = text;
  if (cell.firstChild) getSelection()?.collapse(cell.firstChild, sourceOffset(text, rendered, offset));
}

// follow opens a rendered link
function follow(view: EditorView, link: HTMLElement) {
  if (link.dataset.page) view.state.facet(pageLinks).open(link.dataset.page);
  else window.open(link.dataset.href, '_blank', 'noopener,noreferrer');
}

// rendered is the widget each table DOM currently shows
const rendered = new WeakMap<HTMLElement, Table>();

// Table renders a GFM table whose cells are edited in place, one Markdown row at a time
class Table extends WidgetType {
  constructor(
    readonly doc: EditorState['doc'],
    readonly node: SyntaxNode,
  ) {
    super();
  }
  eq(other: Table) {
    return this.doc.sliceString(this.node.from, this.node.to) === other.doc.sliceString(other.node.from, other.node.to);
  }
  // fill renders every cell, except the one being edited keeps its caret unless its Markdown changed elsewhere
  fill(table: HTMLTableElement) {
    const rows = rowsOf(this.node);
    const delimiter = this.node.getChild('TableDelimiter');
    const align = delimiter ? alignments(this.doc.sliceString(delimiter.from, delimiter.to)) : [];
    rows.forEach((row, r) => {
      const parts = cells(row);
      [...table.rows[r].cells].forEach((cell, c) => {
        const node = parts[c];
        const text = node ? this.doc.sliceString(node.from, node.to) : '';
        if (cell === document.activeElement) {
          if (escapePipes(cell.textContent ?? '') !== text) cell.textContent = text;
          return;
        }
        cell.replaceChildren();
        cell.style.textAlign = align[c] ?? '';
        if (node) inline(this.doc, node, cell);
      });
    });
  }
  // shape is the row and column count, which the DOM must match to be reused
  shape() {
    const rows = rowsOf(this.node);
    return `${rows.length}x${cells(rows[0]).length}`;
  }
  toDOM(view: EditorView) {
    const dom = document.createElement('div');
    dom.className = 'md-table';
    dom.dataset.shape = this.shape();
    const table = dom.appendChild(document.createElement('table'));
    const columns = cells(rowsOf(this.node)[0]).length;
    // rows are cut or padded to the header's width, as GFM does
    rowsOf(this.node).forEach((_, r) => {
      const tr = (r ? (table.tBodies[0] ?? table.createTBody()) : table.createTHead()).insertRow();
      for (let c = 0; c < columns; c++) tr.appendChild(document.createElement(r ? 'td' : 'th')).contentEditable = 'plaintext-only';
    });
    this.fill(table);
    rendered.set(dom, this);

    const cellOf = (event: Event) => (event.target as HTMLElement).closest<HTMLTableCellElement>('th, td') ?? undefined;
    dom.addEventListener('mousedown', (event) => {
      const cell = cellOf(event);
      const link = (event.target as HTMLElement).closest<HTMLElement>('[data-href], [data-page]');
      if (!cell) {
        // beside the table, the click puts the cursor at the end of the nearest row's Markdown, revealing it
        const tr = [...table.rows].find((tr) => event.clientY < tr.getBoundingClientRect().bottom) ?? table.rows[table.rows.length - 1];
        const row = rowsOf(tableAt(view, dom)!)[tr.rowIndex];
        event.preventDefault();
        view.focus();
        view.dispatch({ selection: { anchor: view.state.doc.lineAt(row.to).to } });
        return;
      }
      if (cell === document.activeElement) return;
      event.preventDefault();
      if (link && (event.metaKey || event.ctrlKey)) follow(view, link);
      else edit(view, dom, cell, event.clientX, event.clientY);
    });
    dom.addEventListener('input', (event) => writeCell(view, dom, cellOf(event)!));
    // a cell left behind renders again; this also runs while the view replaces the table, so it must not ask the view
    dom.addEventListener('focusout', () => rendered.get(dom)?.fill(table));
    dom.addEventListener('keydown', (event) => {
      const cell = cellOf(event);
      if (!cell) return;
      const { row, column } = cellAt(cell);
      const mod = event.metaKey || event.ctrlKey;
      if (event.key === 'Tab') {
        // Tab walks cells row by row; past the last cell it adds a row
        const next = event.shiftKey ? column - 1 : column + 1;
        if (next < 0) edit(view, dom, table.rows[row - 1]?.cells[columns - 1]);
        else if (next < columns) edit(view, dom, table.rows[row].cells[next]);
        else if (row + 1 < table.rows.length) edit(view, dom, table.rows[row + 1].cells[0]);
        else addRow(view, dom, 0);
      } else if (event.key === 'Enter') {
        if (row + 1 < table.rows.length) edit(view, dom, table.rows[row + 1].cells[column]);
        else addRow(view, dom, column);
      } else if (event.key === 'Escape') {
        // Escape opens the table's Markdown at the start of this row
        const node = rowsOf(tableAt(view, dom)!)[row];
        view.focus();
        view.dispatch({ selection: { anchor: node.from } });
      } else if (mod && event.key.toLowerCase() === 'z') (event.shiftKey ? redo : undo)(view);
      else if (mod && event.key === 'y') redo(view);
      else return;
      event.preventDefault();
    });

    const pending = focusAfterRender;
    if (pending?.from === this.node.from) {
      focusAfterRender = undefined;
      requestAnimationFrame(() => edit(view, dom, table.rows[pending.row]?.cells[pending.column]));
    }
    return dom;
  }
  // typing keeps the DOM, so the caret and any IME composition survive the rewritten row
  updateDOM(dom: HTMLElement) {
    if (dom.dataset.shape !== this.shape()) return false;
    this.fill(dom.querySelector('table')!);
    rendered.set(dom, this);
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
        case 'Table':
          if (active(from, to)) return;
          add(Decoration.replace({ widget: new Table(doc, node), block: true }), doc.lineAt(from).from, doc.lineAt(to).to);
          return false;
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
        case 'HorizontalRule': {
          // the rule replaces its syntax, so a touched line shows only the dashes
          const visible = active(from, to);
          if (!visible) add(ruleLine, doc.lineAt(from).from);
          markup(from, to, visible);
          return false;
        }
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
      follow(view, link);
      event.preventDefault();
      return true;
    },
  }),
];
