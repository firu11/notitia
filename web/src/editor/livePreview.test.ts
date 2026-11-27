import { expect, test } from 'vitest'
import { EditorState, EditorSelection } from '@codemirror/state'
import { markdown } from '@codemirror/lang-markdown'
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
  expect(replaced(state)).toEqual([])
  state = state.update({ selection: EditorSelection.cursor(doc.length) }).state
  expect(replaced(state)).toEqual([[0, 2], [6, 8]])
})
