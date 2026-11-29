<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue';
import { strToU8, zipSync } from 'fflate';
import type { Login } from '../api/types';
import { useWorkspace } from '../composables/useWorkspace';
import { pageURL, shareID, toPath, withShare } from '../lib/pages';
import Banner from './Banner.vue';
import LoginForm from './LoginForm.vue';
import MarkdownEditor from './MarkdownEditor.vue';
import PageHeader from './PageHeader.vue';
import PageSidebar from './PageSidebar.vue';
import SettingsDialog from './SettingsDialog.vue';
import SignInDialog from './SignInDialog.vue';

const workspace = useWorkspace();
const { screen, pages, selected, draft, saving, pending, status, syncing, error, notice, needsLogin, signingIn } = workspace;
const sidebarOpen = ref(false);
const reconnecting = ref(false);
const settingsOpen = ref(false);
const header = useTemplateRef('header');
const editor = useTemplateRef('editor');
let renaming = Promise.resolve();

function select(path: string) {
  workspace.open(path);
  sidebarOpen.value = false;
}

async function create() {
  if (!(await workspace.create())) return;
  sidebarOpen.value = false;
  await nextTick();
  header.value?.focusName();
}

function rename(name: string) {
  renaming = workspace.move(toPath(name)).catch((e) => {
    error.value = e instanceof Error ? e.message : 'Rename failed.';
  });
}

// a rename remounts the editor, so wait for it before focusing
async function focusEditor() {
  await renaming;
  await nextTick();
  editor.value?.focus();
}

const shared = computed(() => !!shareID(draft.value));

// share marks the page public in its frontmatter and copies the link
function share() {
  const content = shared.value ? draft.value : withShare(draft.value);
  const url = `${location.origin}${pageURL(selected.value)}?share=${shareID(content)}`;
  // copy before awaiting so the click still counts as a user gesture
  navigator.clipboard.writeText(url).catch(() => {});
  if (!shared.value) workspace.edit(content);
  notice.value = `Public link: ${url} — it works once this page syncs. Renaming the page changes the link; remove the share line to unshare.`;
}

function remove() {
  if (confirm(`Delete “${selected.value}”? This also deletes the Markdown file when synced.`)) workspace.remove();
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
      :pages="pages"
      :selected="selected"
      :busy="saving > 0"
      :open="sidebarOpen"
      :status="saving ? 'Saving on this device…' : status"
      :pending="pending"
      :syncing="syncing"
      @select="select"
      @create="create"
      @sync="workspace.sync"
      @settings="settingsOpen = true"
    />
    <button v-if="sidebarOpen" class="scrim" aria-label="Close pages" @click="sidebarOpen = false" />

    <main class="pane">
      <PageHeader
        ref="header"
        :path="selected"
        :busy="saving > 0"
        :shared="shared"
        @rename="rename"
        @download="download"
        @share="share"
        @remove="remove"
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
        <MarkdownEditor v-if="selected" ref="editor" :key="selected" :content="draft" @change="workspace.edit" />
        <section v-else class="empty">
          <p>No page selected.</p>
          <button @click="create">Create your first page</button>
        </section>
      </div>
    </main>

    <SignInDialog v-model:open="reconnecting" :busy="signingIn" :error="error" @login="reconnect" />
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
