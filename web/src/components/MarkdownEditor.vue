<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { EditorState } from '@codemirror/state'
import { EditorView, drawSelection, keymap } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown, markdownKeymap } from '@codemirror/lang-markdown'
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { livePreview } from '../editor/livePreview'

const props = defineProps<{ content: string; path: string }>()
const emit = defineEmits<{ change: [content: string] }>()
const host = ref<HTMLDivElement>()
let view: EditorView | undefined
let external = false

function state() {
  return EditorState.create({
    doc: props.content,
    extensions: [
      history(), drawSelection(), EditorView.lineWrapping,
      markdown({ codeLanguages: languages }),
      syntaxHighlighting(defaultHighlightStyle),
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
watch(() => props.path, () => { view?.setState(state()) })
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
