<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useWorkspace } from '../composables/useWorkspace'
import LoginForm from './LoginForm.vue'
import MarkdownEditor from './MarkdownEditor.vue'
import PageSidebar from './PageSidebar.vue'

const w = useWorkspace()
const { pages, ready, loading, loginPending, needsLogin, error, notice, status, selected, draft, pending, saving } = w
const reconnect = ref(false)
const loginDialog = ref<HTMLDialogElement>()
const sidebarOpen = ref(false)
const filename = ref('')
watch(selected, path => { filename.value = path.slice(0, -3) }, { immediate: true })
watch(reconnect, async open => {
  await nextTick()
  if (open) loginDialog.value?.showModal()
  else loginDialog.value?.close()
})
async function action(fn: () => Promise<void>) {
  try { await fn() } catch (e) { error.value = e instanceof Error ? e.message : 'Action failed.' }
}
function select(path: string) { w.select(path); sidebarOpen.value = false }
async function rename() {
  await action(() => w.move(`${filename.value}.md`))
  filename.value = selected.value.slice(0, -3)
}
function finishRename(event: KeyboardEvent) {
  if (event.key === 'Escape') filename.value = selected.value.slice(0, -3)
  const input = event.target as HTMLInputElement
  input.blur()
}
async function remove() {
  if (confirm(`Delete “${selected.value}”? This also deletes the Markdown file when synced.`)) await w.remove()
}
function download() {
  const url = URL.createObjectURL(new Blob([draft.value], { type: 'text/markdown;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = selected.value.split('/').at(-1) ?? 'note.md'
  a.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <div v-if="loading" class="loading-screen">Opening notebook…</div>
  <main v-else-if="!ready" class="login-screen">
    <div v-if="error" class="message error" role="alert">{{ error }}</div>
    <LoginForm :busy="loginPending" @login="w.login" />
  </main>
  <div v-else class="notebook" :class="{ 'sidebar-open': sidebarOpen }">
    <PageSidebar :pages="pages" :selected="selected" :saving="saving" @select="select" @create="path => action(() => w.create(path))" @forget="action(w.forget)" />
    <button v-if="sidebarOpen" class="sidebar-scrim" aria-label="Close pages" @click="sidebarOpen = false" />
    <main class="writing-pane">
      <header class="toolbar">
        <button class="mobile-menu" aria-label="Toggle pages" @click="sidebarOpen = !sidebarOpen">☰</button>
        <input v-if="selected" v-model="filename" class="filename" aria-label="Filename" spellcheck="false" @blur="rename" @keydown.enter="finishRename" @keydown.esc="finishRename" />
        <details v-if="selected" class="page-actions">
          <summary aria-label="Page actions" title="Page actions">⋯</summary>
          <div class="page-menu">
            <button @click="download">Download</button>
            <button class="delete-action" :disabled="saving > 0" @click="action(remove)">Delete</button>
          </div>
        </details>
      </header>
      <div v-if="error" class="message error" role="alert">{{ error }} <button aria-label="Dismiss error" @click="error = ''">×</button></div>
      <div v-if="notice" class="message" role="status">{{ notice }} <button aria-label="Dismiss notification" @click="notice = ''">×</button></div>
      <div v-if="needsLogin" class="message">Sign in to sync. Your local notes are still available. <button @click="reconnect = true">Sign in</button></div>
      <div class="editor-scroll">
        <MarkdownEditor v-if="selected" :key="selected" :content="draft" @change="w.edit" />
        <section v-else class="empty-notebook">
          <p>No page selected.</p>
          <button class="primary" @click="action(() => w.create('Untitled.md'))">Create your first page</button>
        </section>
      </div>
      <footer class="statusbar">
        <span role="status">{{ saving ? 'Saving on this device…' : status }}</span>
        <button @click="w.sync">Sync now{{ pending ? ` (${pending})` : '' }}</button>
      </footer>
    </main>
    <dialog ref="loginDialog" class="reconnect-dialog" aria-label="Sign in to sync" @close="reconnect = false" @cancel="reconnect = false">
      <div v-if="error" class="message error" role="alert">{{ error }}</div>
      <LoginForm reconnect :busy="loginPending" @login="async credentials => { await w.login(credentials); if (!needsLogin) reconnect = false }" @cancel="reconnect = false" />
    </dialog>
  </div>
</template>
