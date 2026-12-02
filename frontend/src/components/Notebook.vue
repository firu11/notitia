<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue';
import { strToU8, zipSync } from 'fflate';
import type { Login } from '../api/types';
import { useWorkspace } from '../composables/useWorkspace';
import { name, pageURL, shareID, splitShare, toPath, withShare } from '../lib/pages';
import Banner from './Banner.vue';
import DeleteDialog from './DeleteDialog.vue';
import LoginForm from './LoginForm.vue';
import MarkdownEditor from './MarkdownEditor.vue';
import PageHeader from './PageHeader.vue';
import PageSidebar from './PageSidebar.vue';
import SettingsDialog from './SettingsDialog.vue';
import ShareDialog from './ShareDialog.vue';
import SignInDialog from './SignInDialog.vue';

const workspace = useWorkspace();
const { screen, pages, selected, draft, saving, pending, status, syncing, error, notice, needsLogin, signingIn } = workspace;
const sidebarOpen = ref(false);
const reconnecting = ref(false);
const settingsOpen = ref(false);
const shareOpen = ref(false);
const deleting = ref('');
const search = ref('');
const sidebar = useTemplateRef('sidebar');
const editor = useTemplateRef('editor');
let renaming = Promise.resolve();

function select(path: string) {
  workspace.open(path);
  sidebarOpen.value = false;
}

// create names the new page in the sidebar, opening it on mobile
async function create(folder = '') {
  if (!(await workspace.create(folder))) return;
  search.value = '';
  sidebarOpen.value = true;
  await nextTick();
  sidebar.value?.rename(selected.value);
}

function track(move: () => Promise<void>) {
  renaming = move().catch((e) => {
    error.value = e instanceof Error ? e.message : 'Rename failed.';
  });
}

const rename = (from: string, to: string) => track(async () => workspace.move(from, toPath(to)));
const renameFolder = (from: string, to: string) => track(async () => workspace.moveFolder(from, name(toPath(to))));

function done() {
  sidebarOpen.value = false;
  focusEditor();
}

// a rename remounts the editor, so wait for it before focusing
async function focusEditor() {
  await renaming;
  await nextTick();
  editor.value?.focus();
}

// the editor never shows the share line, so edits put it back
const split = computed(() => splitShare(draft.value));
const paths = computed(() => pages.value.map((p) => p.path));
const shareURL = computed(() => {
  const id = shareID(draft.value);
  return id && `${location.origin}${pageURL(selected.value)}?share=${id}`;
});

function edit(content: string) {
  const [id, rest] = split.value;
  workspace.edit(rest === draft.value ? content : withShare(content, id));
}

function save(blob: Blob, filename: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

function download() {
  save(new Blob([draft.value], { type: 'text/markdown;charset=utf-8' }), selected.value.split('/').pop()!);
}

// exportAll zips this device's copy, so unsynced edits are included
function exportAll() {
  const zip = zipSync(Object.fromEntries(pages.value.map((p) => [p.path, strToU8(p.content)])));
  save(new Blob([zip], { type: 'application/zip' }), `notes-${new Date().toISOString().slice(0, 10)}.zip`);
}

async function reconnect(credentials: Login) {
  if (await workspace.login(credentials)) reconnecting.value = false;
}
</script>

<template>
  <div v-if="screen === 'loading'" class="centered">Opening notebook…</div>

  <main v-else-if="screen === 'login'" class="centered">
    <Banner v-if="error" error class="login-error">{{ error }}</Banner>
    <LoginForm :busy="signingIn" @login="workspace.login" />
  </main>

  <div v-else class="notebook">
    <PageSidebar
      ref="sidebar"
      v-model:search="search"
      :pages="pages"
      :selected="selected"
      :busy="saving > 0"
      :open="sidebarOpen"
      :status="saving ? 'Saving on this device…' : status"
      :pending="pending"
      :syncing="syncing"
      @select="select"
      @create="create"
      @rename="rename"
      @rename-folder="renameFolder"
      @remove="deleting = $event"
      @done="done"
      @sync="workspace.sync"
      @settings="settingsOpen = true"
    />
    <button v-if="sidebarOpen" class="scrim" aria-label="Close pages" @click="sidebarOpen = false" />

    <main class="pane">
      <PageHeader
        :path="selected"
        :busy="saving > 0"
        :shared="!!shareURL"
        @rename="rename(selected, $event)"
        @download="download"
        @share="shareOpen = true"
        @remove="deleting = selected"
        @toggle-sidebar="sidebarOpen = !sidebarOpen"
        @done="focusEditor"
      />
      <Banner v-if="error" error dismissible @dismiss="error = ''">{{ error }}</Banner>
      <Banner v-if="notice" dismissible @dismiss="notice = ''">{{ notice }}</Banner>
      <Banner v-if="needsLogin">
        Sign in to sync. Your local notes are still available.
        <button @click="reconnecting = true">Sign in</button>
      </Banner>

      <div class="scroll">
        <MarkdownEditor v-if="selected" ref="editor" :key="selected" :content="split[1]" :highlight="search" :pages="paths" @change="edit" @open="select" />
        <section v-else class="empty">
          <p>No page selected.</p>
          <button @click="create()">Create your first page</button>
        </section>
      </div>
    </main>

    <SignInDialog v-model:open="reconnecting" :busy="signingIn" :error="error" @login="reconnect" />
    <ShareDialog v-model:open="shareOpen" :url="shareURL" @share="workspace.edit(withShare(split[1]))" @unshare="workspace.edit(split[1])" />
    <DeleteDialog :open="!!deleting" :path="deleting" @update:open="deleting = ''" @remove="workspace.remove(deleting)" />
    <SettingsDialog v-model:open="settingsOpen" :pending="pending" @export="exportAll" @forget="workspace.forget" />
  </div>
</template>

<style scoped>
.centered {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 100dvh;
  padding: 1.5rem;
}

.login-error {
  max-width: 23.75rem;
  margin-bottom: 1rem;
}

.notebook {
  display: flex;
  height: 100dvh;
}

.pane {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.scroll {
  flex: 1;
  overflow: auto;
  /* keep the editor centered like the header despite the scrollbar */
  scrollbar-gutter: stable both-edges;
}

.empty {
  max-width: var(--editor-width);
  margin: 12vh auto 0;
  padding: 0 1.75rem 0 5.5rem;
}

.scrim {
  display: none;
}

@media (max-width: 47.5rem) {
  .scrim {
    display: block;
    position: fixed;
    inset: 0;
    z-index: 11;
    width: 100%;
    height: 100%;
    padding: 0;
    border-radius: 0;
  }

  .scrim,
  .scrim:hover {
    background: none;
  }

  .scrim:active {
    transform: none;
  }

  .empty {
    padding: 0 1.5rem;
  }
}
</style>
