import { expect, test } from 'vitest'
import { EditorState, EditorSelection } from '@codemirror/state'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { decorations } from './livePreview'

test('headings keep editable markers in the gutter, hidden outside the active line', () => {
  const doc = '# Heading\n\n**Bold** text'
  let state = EditorState.create({ doc, extensions: [markdown()] })
  let classes: string[] = []
  decorations(state).between(0, doc.length, (_from, _to, value) => {
    if (value.spec.class) classes.push(value.spec.class)
  })
  expect(classes).toContain('md-heading-marker')
  expect(classes).toContain('md-heading md-h1')
  state = state.update({ selection: EditorSelection.cursor(doc.length) }).state
  classes = []
  decorations(state).between(0, doc.length, (_from, _to, value) => {
    if (value.spec.class) classes.push(value.spec.class)
  })
  expect(classes).toContain('md-heading-marker md-marker-hidden')
  expect(classes).toContain('md-heading md-h1')
})

test('tasks reveal source instead of a checkbox on the active line', () => {
  const doc = '- [ ] task\n\n~~strike~~'
  let state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] })
  const visible = (s: EditorState) => {
    const classes: string[] = []
    let widgets = 0
    decorations(s).between(0, doc.length, (_from, _to, value) => {
      if (value.spec.class) classes.push(value.spec.class)
      if (value.spec.widget) widgets++
    })
    return { classes, widgets }
  }
  expect(visible(state).widgets).toBe(0)
  expect(visible(state).classes).toContain('md-syntax')
  expect(visible(state).classes).toContain('md-strike')
  state = state.update({ selection: EditorSelection.cursor(doc.length) }).state
  expect(visible(state).widgets).toBe(2)
  expect(visible(state).classes).toContain('md-strike')
  expect(visible(state).classes).toContain('md-syntax')
})

test('inline Markdown delimiters hide when the cursor leaves their line', () => {
  const doc = '**Bold**\n\nOther line'
  let state = EditorState.create({ doc, extensions: [markdown()] })
  const replaced = (s: EditorState) => {
    const ranges: number[][] = []
    decorations(s).between(0, doc.length, (from, to, value) => {
      if (value.spec.class === undefined && from !== to) ranges.push([from, to])
    })
    return ranges
  }
  const classes = (s: EditorState) => {
    const result: string[] = []
    decorations(s).between(0, 8, (_from, _to, value) => {
      if (value.spec.class) result.push(value.spec.class)
    })
    return result
  }
  expect(replaced(state)).toEqual([])
  expect(classes(state)).toContain('md-strong')
  expect(classes(state).filter(name => name === 'md-syntax')).toHaveLength(2)
  state = state.update({ selection: EditorSelection.cursor(doc.length) }).state
  expect(replaced(state)).toEqual([[0, 2], [6, 8]])
  expect(classes(state)).toContain('md-strong')
  expect(classes(state)).not.toContain('md-syntax')
})

test('code fences and language stay visible anywhere inside their block', () => {
  const doc = 'Before\n\n```ts\nconst a = 1\n\nconst b = 2\n```\n\nAfter\n\n```go\nother()\n```'
  let state = EditorState.create({ doc, extensions: [markdown()] })
  const first = doc.indexOf('```ts')
  const end = doc.indexOf('```', first + 3) + 3
  const visible = (from: number, to: number) => {
    const markers: string[] = []
    decorations(state).between(from, to, (start, end, value) => {
      if (value.spec.class === 'md-syntax') markers.push(doc.slice(start, end))
    })
    return markers
  }
  expect(visible(first, end)).toEqual([])
  for (const position of [first, doc.indexOf('const a'), doc.indexOf('\n\n', first) + 1, doc.indexOf('const b'), end - 1]) {
    state = state.update({ selection: EditorSelection.cursor(position) }).state
    expect(visible(first, end)).toEqual(['```', 'ts', '```'])
    expect(visible(doc.indexOf('```go'), doc.length)).toEqual([])
  }
  state = state.update({ selection: EditorSelection.cursor(doc.indexOf('After')) }).state
  expect(visible(first, end)).toEqual([])
})

test('unordered lists render small squares without changing ordered lists', () => {
  const doc = '- first\n+ second\n* third\n\n1. ordered\n\nOutside'
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(doc.length),
    extensions: [markdown()],
  })
  const bullets: string[] = []
  let ordered = ''
  decorations(state).between(0, doc.length, (from, to, value) => {
    if (value.spec.widget?.className === 'md-bullet') bullets.push(value.spec.widget.text)
    if (value.spec.class === 'md-list-marker') ordered = doc.slice(from, to)
  })
  expect(bullets).toEqual(['▪', '▪', '▪'])
  expect(ordered).toBe('1.')
})
