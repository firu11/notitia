<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useWorkspace } from '../composables/useWorkspace'
import LoginForm from './LoginForm.vue'
import MarkdownEditor from './MarkdownEditor.vue'
import PageSidebar from './PageSidebar.vue'

const w = useWorkspace()
const { pages, ready, loading, loginPending, needsLogin, error, notice, status, selected, draft, pending, saving } = w
const reconnect = ref(false)
const loginDialog = ref<HTMLDialogElement>()
const sidebarOpen = ref(false)
const moving = ref(false)
const destination = ref('')
const words = computed(() => draft.value.trim().split(/\s+/).filter(Boolean).length)
watch(reconnect, async open => {
  await nextTick()
  if (open) loginDialog.value?.showModal()
  else loginDialog.value?.close()
})
async function action(fn: () => Promise<void>) {
  try { await fn() } catch (e) { error.value = e instanceof Error ? e.message : 'Action failed.' }
}
function select(path: string) { w.select(path); sidebarOpen.value = false; moving.value = false }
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
        <span class="breadcrumb">{{ selected || 'Your notebook' }}</span>
        <div class="page-actions">
          <template v-if="selected">
            <button @click="destination = selected; moving = !moving">Move</button>
            <button @click="download">Download</button>
            <button class="delete-action" :disabled="saving > 0" @click="action(remove)">Delete</button>
          </template>
        </div>
      </header>
      <div v-if="error" class="message error" role="alert">{{ error }} <button aria-label="Dismiss error" @click="error = ''">×</button></div>
      <div v-if="notice" class="message" role="status">{{ notice }} <button aria-label="Dismiss notification" @click="notice = ''">×</button></div>
      <div v-if="needsLogin" class="message">Sign in to sync. Your local notes are still available. <button @click="reconnect = true">Sign in</button></div>
      <form v-if="moving" class="move-form" @submit.prevent="action(async () => { await w.move(destination); moving = false })">
        <label>Move to<input v-model="destination" aria-label="Destination path" required /></label>
        <button class="primary" type="submit">Move page</button>
        <button type="button" @click="moving = false">Cancel</button>
      </form>
      <div class="editor-scroll">
        <MarkdownEditor v-if="selected" :key="selected" :path="selected" :content="draft" @change="w.edit" />
        <section v-else class="empty-notebook">
          <span class="empty-symbol" aria-hidden="true">¶</span>
          <h1>Give a thought a home.</h1>
          <p>Create a page in the sidebar. A name is enough.<br />Folders can come later.</p>
          <button class="primary" @click="action(() => w.create('Untitled.md'))">Create your first page</button>
        </section>
      </div>
      <footer class="statusbar">
        <span class="sync-indicator" :class="{ pending: pending || saving }" aria-hidden="true" />
        <span role="status">{{ saving ? 'Saving on this device…' : status }}</span>
        <button @click="w.sync">Sync now{{ pending ? ` (${pending})` : '' }}</button>
        <span class="word-count">{{ words }} {{ words === 1 ? 'word' : 'words' }}</span>
      </footer>
    </main>
    <dialog ref="loginDialog" class="reconnect-dialog" aria-label="Sign in to sync" @close="reconnect = false" @cancel="reconnect = false">
      <div v-if="error" class="message error" role="alert">{{ error }}</div>
      <LoginForm reconnect :busy="loginPending" @login="async credentials => { await w.login(credentials); if (!needsLogin) reconnect = false }" @cancel="reconnect = false" />
    </dialog>
  </div>
</template>
