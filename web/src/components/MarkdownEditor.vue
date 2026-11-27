<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { EditorState } from '@codemirror/state'
import { EditorView, drawSelection, keymap } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { tags } from '@lezer/highlight'
import { livePreview } from '../editor/livePreview'

const props = defineProps<{ content: string }>()
const emit = defineEmits<{ change: [content: string] }>()
const host = ref<HTMLDivElement>()
let view: EditorView | undefined
let external = false

function state() {
  return EditorState.create({
    doc: props.content,
    extensions: [
      history(), drawSelection(), EditorView.lineWrapping, EditorView.darkTheme.of(true),
      markdown({ base: markdownLanguage, codeLanguages: languages }),
      syntaxHighlighting(HighlightStyle.define([
        { tag: tags.keyword, color: '#c9a1df' },
        { tag: tags.string, color: '#a8c29f' },
        { tag: [tags.number, tags.bool], color: '#d1b58d' },
        { tag: tags.comment, color: '#92969f' },
        { tag: [tags.function(tags.variableName), tags.typeName], color: '#b6c8de' },
      ])),
      keymap.of([...markdownKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
      livePreview,
      EditorView.contentAttributes.of({ 'aria-label': 'Markdown editor', spellcheck: 'true' }),
      EditorView.updateListener.of(update => {
        if (update.docChanged && !external) emit('change', update.state.doc.toString())
      }),
    ],
  })
}
onMounted(() => { view = new EditorView({ state: state(), parent: host.value }) })
watch(() => props.content, content => {
  if (!view || view.state.doc.toString() === content) return
  external = true
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: content } })
  external = false
})
onBeforeUnmount(() => view?.destroy())
</script>

<template>
  <div ref="host" class="markdown-editor" />
</template>

<style scoped>
.markdown-editor {
  max-width: 820px;
  margin: 26px auto 80px;
  padding: 0 28px 0 88px;
}

.markdown-editor :deep(.cm-editor) {
  font-size: 16px;
}

.markdown-editor :deep(.cm-editor.cm-focused) {
  outline: none;
}

.markdown-editor :deep(.cm-scroller) {
  font-family: var(--mono);
  line-height: 1.7;
  overflow: visible;
}

.markdown-editor :deep(.cm-content) {
  padding: 0 0 30vh;
  caret-color: var(--ink);
}

.markdown-editor :deep(.cm-line) {
  position: relative;
  padding: 0;
}

.markdown-editor :deep(.cm-selectionBackground) {
  background: #404752 !important;
}

.markdown-editor :deep(.cm-cursor) {
  border-left-color: var(--ink);
}

.markdown-editor :deep(.md-heading) {
  padding-block: .65em .35em;
  font-weight: 650;
  line-height: 1.4;
}

.markdown-editor :deep(.md-h1) { font-size: 1.8em; }
.markdown-editor :deep(.md-h2) { font-size: 1.5em; }
.markdown-editor :deep(.md-h3) { font-size: 1.25em; }
.markdown-editor :deep(.md-h4) { font-size: 1.1em; }
.markdown-editor :deep(.md-h5), .markdown-editor :deep(.md-h6) { font-size: 1em; }

.markdown-editor :deep(.md-heading-marker) {
  position: absolute;
  right: 100%;
  top: .65em;
  color: var(--muted);
  font-size: inherit;
  font-weight: inherit;
  white-space: pre;
}

.markdown-editor :deep(.md-marker-hidden) { visibility: hidden; }
.markdown-editor :deep(.md-strong) { font-weight: 700; }
.markdown-editor :deep(.md-em) { font-style: italic; }
.markdown-editor :deep(.md-strike) { text-decoration: line-through; }

.markdown-editor :deep(.md-inline-code) {
  border-radius: 2px;
  background: #ffffff08;
}

.markdown-editor :deep(.md-code-line) {
  background: #ffffff05;
}

.markdown-editor :deep(.md-link) {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}

.markdown-editor :deep(.md-quote) {
  color: var(--muted);
  font-style: italic;
}

.markdown-editor :deep(.md-bullet), .markdown-editor :deep(.md-list-marker) {
  display: inline-block;
  min-width: 1ch;
  color: var(--muted);
  text-align: center;
}

.markdown-editor :deep(.md-bullet) {
  transform: scale(.65);
}

.markdown-editor :deep(.md-syntax), .markdown-editor :deep(.md-syntax span) {
  color: var(--syntax);
  font-weight: 400;
  font-style: normal;
  text-decoration: none;
}

.markdown-editor :deep(.md-checkbox) {
  width: 14px;
  height: 14px;
  margin: 0 6px 0 0;
  accent-color: var(--accent);
  vertical-align: middle;
  cursor: pointer;
}

.markdown-editor :deep(.md-image) {
  max-width: 100%;
  max-height: 500px;
  object-fit: contain;
  vertical-align: middle;
}

.markdown-editor :deep(.md-rule-line) {
  border-bottom: 1px solid var(--line);
}

@media (max-width: 760px) {
  .markdown-editor {
    margin-top: 12px;
    padding: 0 16px 0 72px;
  }

  .markdown-editor :deep(.cm-editor) {
    font-size: 15px;
  }
}
</style>
