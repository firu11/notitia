import { StateField, type EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'

class Marker extends WidgetType {
  constructor(readonly text: string, readonly className: string) { super() }
  eq(other: Marker) { return this.text === other.text && this.className === other.className }
  toDOM() {
    const span = document.createElement('span')
    span.className = this.className
    span.textContent = this.text
    span.setAttribute('aria-hidden', 'true')
    return span
  }
}

class ImageWidget extends WidgetType {
  constructor(readonly src: string, readonly alt: string) { super() }
  eq(other: ImageWidget) { return this.src === other.src && this.alt === other.alt }
  toDOM() {
    const img = document.createElement('img')
    img.src = this.src
    img.alt = this.alt
    img.loading = 'lazy'
    img.referrerPolicy = 'no-referrer'
    img.className = 'md-image'
    return img
  }
}

class Checkbox extends WidgetType {
  constructor(readonly checked: boolean, readonly from: number) { super() }
  eq(other: Checkbox) { return this.checked === other.checked && this.from === other.from }
  toDOM(view: EditorView) {
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.checked = this.checked
    input.className = 'md-checkbox'
    input.setAttribute('aria-label', 'Toggle task')
    input.addEventListener('change', () => view.dispatch({
      changes: { from: this.from, to: this.from + 3, insert: input.checked ? '[x]' : '[ ]' },
    }))
    return input
  }
  ignoreEvent() { return true }
}

function safeURL(value: string, images = false) {
  try {
    const url = new URL(value, location.origin)
    if (['http:', 'https:', ...(images ? [] : ['mailto:'])].includes(url.protocol)) return url.href
  } catch { /* invalid markdown URL */ }
  return ''
}

const classes: Record<string, string> = {
  StrongEmphasis: 'md-strong', Emphasis: 'md-em', Strikethrough: 'md-strike',
  InlineCode: 'md-inline-code', Blockquote: 'md-quote',
}

export function decorations(state: EditorState): DecorationSet {
  const ranges: Range<Decoration>[] = []
  const active = (from: number, to: number) => state.selection.ranges.some(selection => {
    const start = state.doc.lineAt(selection.from).from
    const end = state.doc.lineAt(selection.to).to
    return from <= end && to >= start
  })
  const syntax = (from: number, to: number, visible = active(from, to)) => {
    if (to <= from) return
    ranges.push((visible ? Decoration.mark({ class: 'md-syntax' }) : Decoration.replace({})).range(from, to))
  }
  // ponytail: rebuild document decorations; move to incremental ranges for very large notes
  syntaxTree(state).iterate({
    enter(node) {
      const { from, to, name } = node
      const text = state.doc.sliceString(from, to)
      const current = active(from, to)
      const line = state.doc.lineAt(from)
      if (/^ATXHeading[1-6]$/.test(name)) {
        const level = Number(name.at(-1))
        ranges.push(Decoration.line({ class: `md-heading md-h${level}` }).range(line.from))
        const prefix = /^(#{1,6})[ \t]+/.exec(text)
        if (prefix) {
          ranges.push(Decoration.mark({ class: `md-heading-marker${current ? '' : ' md-marker-hidden'}` }).range(from, from + prefix[0].length))
        }
      }
      if (/^SetextHeading/.test(name)) {
        ranges.push(Decoration.line({ class: `md-heading md-h${name.at(-1)}` }).range(line.from))
      }
      if (classes[name]) ranges.push(Decoration.mark({ class: classes[name] }).range(from, to))
      if (name === 'FencedCode' || name === 'CodeBlock') {
        for (let n = line.number; n <= state.doc.lineAt(to).number; n++) {
          ranges.push(Decoration.line({ class: 'md-code-line' }).range(state.doc.line(n).from))
        }
      }
      if (name === 'HeaderMark') {
        if (from !== node.node.parent?.from || node.node.parent?.name.startsWith('SetextHeading')) syntax(from, to)
        return false
      }
      if (['EmphasisMark', 'StrikethroughMark', 'CodeMark', 'QuoteMark', 'CodeInfo'].includes(name)) {
        const parent = node.node.parent
        syntax(from, to, parent?.name === 'FencedCode' ? active(parent.from, parent.to) : current)
      }
      if (name === 'ListMark') {
        if (current || !/^[-+*]$/.test(text)) {
          ranges.push(Decoration.mark({ class: current ? 'md-list-marker md-syntax' : 'md-list-marker' }).range(from, to))
        } else {
          ranges.push(Decoration.replace({ widget: new Marker('•', 'md-bullet') }).range(from, to))
        }
      }
      if (name === 'TaskMarker') {
        const widget = new Checkbox(text.toLowerCase() === '[x]', from)
        if (current) {
          ranges.push(Decoration.widget({ widget, side: -1 }).range(from))
          syntax(from, to)
        } else {
          ranges.push(Decoration.replace({ widget }).range(from, to))
        }
      }
      if (name === 'HorizontalRule') {
        ranges.push(Decoration.line({ class: 'md-rule-line' }).range(line.from))
        syntax(from, to)
        return false
      }
      if (name === 'Image') {
        const match = /^!\[([^\]]*)\]\((\S+?)(?:\s+"[^"]*")?\)$/.exec(text)
        const url = match && safeURL(match[2], true)
        if (match && url) {
          const widget = new ImageWidget(url, match[1])
          if (current) {
            syntax(from, to)
            ranges.push(Decoration.widget({ widget, side: 1 }).range(to))
          } else {
            ranges.push(Decoration.replace({ widget }).range(from, to))
          }
          return false
        }
      }
      if (name === 'Link') {
        const match = /^\[([^\]]*)\]\((\S+?)(?:\s+"[^"]*")?\)$/.exec(text)
        const url = match && safeURL(match[2])
        if (match && url) {
          syntax(from, from + 1)
          syntax(from + 1 + match[1].length, to)
          ranges.push(Decoration.mark({ attributes: { 'data-href': url }, class: 'md-link' }).range(from + 1, from + 1 + match[1].length))
        }
      }
    },
  })
  return Decoration.set(ranges, true)
}

export const livePreview = [
  StateField.define<DecorationSet>({
    create: decorations,
    update(value, transaction) {
      return transaction.docChanged || transaction.selection || transaction.reconfigured
        ? decorations(transaction.state) : value
    },
    provide: field => EditorView.decorations.from(field),
  }),
  EditorView.domEventHandlers({
    click(event) {
      const target = (event.target as HTMLElement).closest<HTMLElement>('[data-href]')
      if (target && (event.metaKey || event.ctrlKey)) {
        window.open(target.dataset.href, '_blank', 'noopener,noreferrer')
        event.preventDefault()
        return true
      }
      return false
    },
  }),
]
