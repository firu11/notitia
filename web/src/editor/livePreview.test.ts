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

test('tasks keep their checkbox and strikethrough stays rendered while editing', () => {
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
  expect(visible(state).widgets).toBe(1)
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
