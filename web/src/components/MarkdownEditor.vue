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
