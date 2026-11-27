<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { Ellipsis, Menu, X } from '@lucide/vue'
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
const filenameInput = ref<HTMLInputElement>()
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
async function create() {
  if (!await w.create()) return
  sidebarOpen.value = false
  await nextTick()
  filenameInput.value?.focus()
  filenameInput.value?.select()
}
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
  <div v-else class="notebook">
    <PageSidebar :pages="pages" :selected="selected" :saving="saving" :open="sidebarOpen" @select="select" @create="create" @forget="action(w.forget)" />
    <button v-if="sidebarOpen" class="sidebar-scrim" aria-label="Close pages" @click="sidebarOpen = false" />
    <main class="writing-pane">
      <header class="toolbar">
        <button class="icon-button quiet mobile-menu" aria-label="Toggle pages" @click="sidebarOpen = !sidebarOpen"><Menu aria-hidden="true" /></button>
        <input v-if="selected" ref="filenameInput" v-model="filename" class="filename quiet" aria-label="Filename" spellcheck="false" @blur="rename" @keydown.enter="finishRename" @keydown.esc="finishRename" />
        <details v-if="selected" class="page-actions">
          <summary class="icon-button quiet" aria-label="Page actions" title="Page actions"><Ellipsis aria-hidden="true" /></summary>
          <div class="page-menu">
            <button class="quiet" @click="download">Download</button>
            <button class="quiet delete-action" :disabled="saving > 0" @click="action(remove)">Delete</button>
          </div>
        </details>
      </header>
      <div v-if="error" class="message error" role="alert">{{ error }} <button class="icon-button quiet" aria-label="Dismiss error" @click="error = ''"><X aria-hidden="true" /></button></div>
      <div v-if="notice" class="message" role="status">{{ notice }} <button class="icon-button quiet" aria-label="Dismiss notification" @click="notice = ''"><X aria-hidden="true" /></button></div>
      <div v-if="needsLogin" class="message">Sign in to sync. Your local notes are still available. <button @click="reconnect = true">Sign in</button></div>
      <div class="editor-scroll">
        <MarkdownEditor v-if="selected" :key="selected" :content="draft" @change="w.edit" />
        <section v-else class="empty-notebook">
          <p>No page selected.</p>
          <button @click="create">Create your first page</button>
        </section>
      </div>
      <footer class="statusbar">
        <span role="status">{{ saving ? 'Saving on this device…' : status }}</span>
        <button class="quiet" @click="w.sync">Sync now{{ pending ? ` (${pending})` : '' }}</button>
      </footer>
    </main>
    <dialog ref="loginDialog" class="reconnect-dialog" aria-label="Sign in to sync" @close="reconnect = false" @cancel="reconnect = false">
      <div v-if="error" class="message error" role="alert">{{ error }}</div>
      <LoginForm reconnect :busy="loginPending" @login="async credentials => { await w.login(credentials); if (!needsLogin) reconnect = false }" @cancel="reconnect = false" />
    </dialog>
  </div>
</template>

<style scoped>
.notebook {
  display: flex;
  height: 100dvh;
}

.writing-pane {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  max-width: 820px;
  min-height: 58px;
  margin: 0 auto;
  padding: 12px 28px 12px 88px;
}

.filename {
  flex: 1;
  padding-inline: 0;
  font-family: var(--mono);
  font-size: 15px;
}

.page-actions {
  position: relative;
}

.page-menu {
  display: grid;
  position: absolute;
  top: 100%;
  right: 0;
  z-index: 5;
  min-width: 110px;
  padding: 4px;
  border: 1px solid var(--line);
  background: var(--sidebar);
}

.page-menu button {
  text-align: left;
}

.delete-action {
  color: var(--syntax);
}

.editor-scroll {
  flex: 1;
  overflow: auto;
}

.statusbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 12px;
  color: var(--muted);
  font-size: 11px;
}

.message {
  padding: 10px 18px;
  background: #2a3039;
  color: var(--accent);
  font-size: 13px;
  line-height: 1.6;
}

.message.error {
  background: #39282b;
  color: #edb1b1;
}

.empty-notebook {
  max-width: 820px;
  margin: 12vh auto 0;
  padding: 0 28px 0 88px;
}

.login-screen, .loading-screen {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 100dvh;
  padding: 24px;
}

.login-screen .message {
  max-width: 380px;
  margin-bottom: 16px;
}

.reconnect-dialog {
  width: min(380px, calc(100vw - 32px));
  padding: 0;
  border: 1px solid var(--line);
  background: var(--background);
  color: var(--ink);
}

.reconnect-dialog::backdrop {
  background: #0008;
}

.mobile-menu {
  display: none;
}

@media (max-width: 760px) {
  .sidebar-scrim {
    position: fixed;
    inset: 0;
    z-index: 11;
    width: 100%;
    height: 100%;
    padding: 0;
    border-radius: 0;
    background: #0008;
  }

  .sidebar-scrim:active {
    transform: none;
  }

  .mobile-menu {
    display: inline-grid;
  }

  .toolbar {
    padding: 10px 16px;
  }

  .empty-notebook {
    padding: 0 24px;
  }
}
</style>
