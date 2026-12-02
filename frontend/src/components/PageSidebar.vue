<script setup lang="ts">
import { computed, nextTick, reactive, ref, useTemplateRef, watch, watchEffect } from 'vue';
import { ChevronRight, File, FileText, Folder as FolderIcon, FolderOpen, Link, Pencil, Plus, RefreshCw, Settings, Trash2 } from '@lucide/vue';
import { name, shareID, type LocalPage } from '../lib/pages';
import { cycleTheme, settings, themes } from '../lib/settings';
import ContextMenu from './ContextMenu.vue';

const props = defineProps<{ pages: LocalPage[]; selected: string; busy: boolean; open: boolean; status: string; pending: number; syncing: boolean }>();
const emit = defineEmits<{
  select: [path: string];
  create: [folder: string];
  rename: [from: string, name: string];
  renameFolder: [from: string, name: string];
  remove: [path: string];
  done: [];
  sync: [];
  settings: [];
}>();
const search = defineModel<string>('search', { default: '' });
const list = useTemplateRef('list');
const menu = useTemplateRef('menu');
// collapsed folders belong to this browser, like settings
const collapsed = reactive(new Set<string>(JSON.parse(localStorage.getItem('collapsed') ?? '[]')));
watchEffect(() => localStorage.setItem('collapsed', JSON.stringify([...collapsed])));

interface Folder {
  folders: Map<string, Folder>;
  pages: LocalPage[];
}
type Row = { depth: number; label: string } & ({ folder: string } | { page: LocalPage });

// rows flattens the directory tree, folders before pages; pages arrive sorted by path
const rows = computed(() => {
  const query = search.value.toLowerCase();
  const root: Folder = { folders: new Map(), pages: [] };
  for (const page of props.pages) {
    if (!page.path.toLowerCase().includes(query) && !page.content.toLowerCase().includes(query)) continue;
    let folder = root;
    for (const part of page.path.split('/').slice(0, -1)) {
      if (!folder.folders.has(part)) folder.folders.set(part, { folders: new Map(), pages: [] });
      folder = folder.folders.get(part)!;
    }
    folder.pages.push(page);
  }
  const rows: Row[] = [];
  const walk = (folder: Folder, prefix: string, depth: number) => {
    for (const [label, child] of [...folder.folders].sort(([a], [b]) => a.localeCompare(b))) {
      const path = prefix + label;
      rows.push({ depth, label, folder: path });
      // searching shows every match, even inside collapsed folders
      if (query || !collapsed.has(path)) walk(child, `${path}/`, depth + 1);
    }
    for (const page of folder.pages) rows.push({ depth, label: name(page.path.slice(prefix.length)), page });
  };
  walk(root, '', 0);
  return rows;
});

const syncLabel = computed(() => (props.pending ? `Sync now (${props.pending} pending)` : 'Sync now'));

// while searching, Tab and the arrow keys move through matches without leaving the search field
const matches = computed(() => rows.value.flatMap((row) => ('page' in row ? [row.page.path] : [])));
const highlighted = ref(0);
const focused = ref(false);
watch(search, () => (highlighted.value = 0));

async function step(event: KeyboardEvent, forward = !event.shiftKey) {
  const count = matches.value.length;
  if (!search.value || !count) return;
  event.preventDefault();
  highlighted.value = (highlighted.value + (forward ? 1 : count - 1)) % count;
  await nextTick();
  list.value?.querySelector('.highlighted')?.scrollIntoView({ block: 'nearest' });
}

function openActive() {
  const path = matches.value[highlighted.value];
  if (path) emit('select', path);
}

function toggle(folder: string) {
  if (!collapsed.delete(folder)) collapsed.add(folder);
}

const key = (row: Row) => ('folder' in row ? `${row.folder}/` : row.page.path);
const parent = (row: Row) => key(row).slice(0, -('folder' in row ? row.label.length + 1 : row.label.length + 3));

// editing is the key of the row being renamed in place
const editing = ref('');
const newName = ref('');

async function startRename(row: Row) {
  editing.value = key(row);
  newName.value = row.label;
  await nextTick();
  const input = list.value?.querySelector<HTMLInputElement>('.editing input');
  input?.focus();
  input?.select();
}

function commitRename(row: Row, enter = false) {
  if (editing.value !== key(row)) return;
  editing.value = '';
  if (newName.value !== row.label) {
    const name = parent(row) + newName.value;
    if ('folder' in row) emit('renameFolder', row.folder, name);
    else emit('rename', row.page.path, name);
  }
  if (enter && 'page' in row && row.page.path === props.selected) emit('done');
}

// dragging is the page being dragged; target is the folder under it, '' for the root
const dragging = ref('');
const target = ref<string>();

function startDrag(event: DragEvent, path: string) {
  dragging.value = path;
  // Firefox only starts a drag that carries data
  event.dataTransfer?.setData('text/plain', path);
}

function over(event: DragEvent, folder: string) {
  if (!dragging.value) return;
  event.preventDefault();
  event.stopPropagation();
  target.value = folder;
}

function drop(folder: string) {
  const from = dragging.value;
  endDrag();
  if (from) emit('rename', from, name((folder && `${folder}/`) + from.split('/').pop()));
}

function endDrag() {
  dragging.value = '';
  target.value = undefined;
}

function showMenu(event: MouseEvent, row?: Row) {
  const create = (folder = '') => ({ label: 'New page', icon: Plus, action: () => emit('create', folder) });
  const rename = (row: Row) => ({ label: 'Rename', icon: Pencil, action: () => startRename(row) });
  if (!row) menu.value?.show(event, [create()]);
  else if ('folder' in row) menu.value?.show(event, [create(row.folder), rename(row)]);
  else menu.value?.show(event, [rename(row), { label: 'Delete', icon: Trash2, danger: true, action: () => emit('remove', row.page.path) }]);
}

defineExpose({
  // rename starts renaming a page in place, expanding its folders first
  rename(path: string) {
    const parts = path.split('/').slice(0, -1);
    parts.forEach((_, i) => collapsed.delete(parts.slice(0, i + 1).join('/')));
    nextTick(() => {
      const row = rows.value.find((r) => 'page' in r && r.page.path === path);
      if (row) startRename(row);
    });
  },
});
</script>

<template>
  <aside class="sidebar" :class="{ open }" aria-label="Pages">
    <div class="tools">
      <input v-model="search" type="search" aria-label="Search pages" placeholder="Search pages…" @focus="focused = true" @blur="focused = false" @keydown.enter="openActive" @keydown.tab="step" @keydown.down="step($event, true)" @keydown.up="step($event, false)" />
      <button class="icon-button" aria-label="New page" title="New page" :disabled="busy" @click="emit('create', '')"><Plus aria-hidden="true" /></button>
    </div>
    <nav
      ref="list"
      class="page-list"
      :class="{ target: target === '' }"
      aria-label="Notebook files"
      @contextmenu="showMenu($event)"
      @dragover="over($event, '')"
      @drop.prevent="drop('')"
    >
      <template v-for="row in rows" :key="key(row)">
        <div v-if="editing === key(row)" class="row editing" :style="{ '--depth': row.depth }" @contextmenu.stop>
          <FolderOpen v-if="'folder' in row" class="icon" aria-hidden="true" />
          <FileText v-else class="icon" aria-hidden="true" />
          <input
            v-model="newName"
            :aria-label="'folder' in row ? 'Folder name' : 'Page name'"
            spellcheck="false"
            @blur="commitRename(row)"
            @keydown.enter.prevent="commitRename(row, true)"
            @keydown.esc="editing = ''"
          />
        </div>
        <button
          v-else-if="'folder' in row"
          class="row quiet"
          :style="{ '--depth': row.depth }"
          :aria-expanded="search ? true : !collapsed.has(row.folder)"
          :title="row.folder"
          :class="{ target: target === row.folder }"
          @click="toggle(row.folder)"
          @contextmenu.stop="showMenu($event, row)"
          @dragover="over($event, row.folder)"
          @drop.prevent.stop="drop(row.folder)"
        >
          <FolderOpen v-if="search || !collapsed.has(row.folder)" class="icon" aria-hidden="true" />
          <FolderIcon v-else class="icon" aria-hidden="true" />
          <span class="label">{{ row.label }}/</span>
          <ChevronRight class="chevron" aria-hidden="true" />
        </button>
        <button
          v-else
          class="row page quiet"
          :class="{ highlighted: focused && search && row.page.path === matches[highlighted] }"
          :style="{ '--depth': row.depth }"
          :aria-current="row.page.path === selected ? 'page' : undefined"
          :disabled="busy"
          :title="row.page.path"
          draggable="true"
          @click="emit('select', row.page.path)"
          @contextmenu.stop="showMenu($event, row)"
          @dragstart="startDrag($event, row.page.path)"
          @dragend="endDrag"
          @dragover="over($event, parent(row).slice(0, -1))"
          @drop.prevent.stop="drop(parent(row).slice(0, -1))"
        >
          <FileText v-if="row.page.content.trim()" class="icon" aria-hidden="true" />
          <File v-else class="icon" aria-hidden="true" />
          <span class="label">{{ row.label }}</span>
          <Link v-if="shareID(row.page.content)" class="icon" role="img" aria-label="Shared" />
          <span v-if="row.page.dirty" class="dirty" aria-label="Pending sync" />
        </button>
      </template>
      <p v-if="!rows.length" class="empty">{{ search ? 'No matching pages.' : 'Start with a new page.' }}</p>
    </nav>
    <ContextMenu ref="menu" />
    <div class="sync">
      <span role="status">{{ status }}</span>
      <button class="icon-button quiet" :aria-label="syncLabel" :title="syncLabel" @click="emit('sync')"><RefreshCw :class="{ spinning: syncing }" aria-hidden="true" /></button>
    </div>
    <footer>
      <button class="settings quiet" @click="emit('settings')"><Settings aria-hidden="true" />Settings</button>
      <button class="icon-button quiet" :aria-label="`Theme: ${settings.theme}`" :title="`Theme: ${settings.theme}`" @click="cycleTheme">
        <component :is="themes[settings.theme as keyof typeof themes]" aria-hidden="true" />
      </button>
    </footer>
  </aside>
</template>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  width: 16.25rem;
  padding: 0.5rem;
  background: var(--sidebar);
  font-size: 0.8125rem;
}

.tools {
  display: flex;
  gap: 0.25rem;
  margin-bottom: 0.875rem;
}

.tools input {
  padding-inline: 0.5rem;
}

.tools input::-webkit-search-cancel-button {
  cursor: pointer;
}

.page-list {
  flex: 1;
  overflow-y: auto;
  border-radius: 0.1875rem;
}

.row {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  width: 100%;
  height: auto;
  padding: 0.3125rem 0.5rem 0.3125rem calc(0.5rem + var(--depth) * 0.875rem);
  margin: 0.125rem 0;
  text-align: left;
}

.editing input {
  height: auto;
  padding: 0;
  caret-color: var(--accent);

  &,
  &:hover,
  &:focus {
    background: transparent;
  }
}

.page[aria-current='page'] {
  background: var(--control);
}

.page-list.target,
.row.target,
.page.highlighted {
  outline: 1px solid var(--accent);
  outline-offset: -1px;
}

/* outside the list, where rows cannot paint over it */
.page-list.target {
  outline-offset: 0;
}

.icon,
.chevron {
  flex-shrink: 0;
  width: 0.875rem;
  height: 0.875rem;
  color: var(--muted);
}

.chevron {
  transition: transform 0.1s;
}

[aria-expanded='true'] .chevron {
  transform: rotate(90deg);
}

.label {
  margin-right: auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dirty {
  flex-shrink: 0;
  width: 0.25rem;
  height: 0.25rem;
  border-radius: 50%;
  background: var(--pending);
}

.sync {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.5rem 0 0 0.5rem;
  color: var(--muted);
  font-size: 0.75rem;
}

.sync span {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.spinning {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

footer {
  display: flex;
  gap: 0.25rem;
  padding-top: 0.25rem;
  color: var(--muted);
}

.settings {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 0.5rem;
}

.settings .lucide {
  width: 1rem;
  height: 1rem;
}

.empty {
  margin: 0;
  padding: 0.5rem;
  font-size: 0.75rem;
  text-align: center;
}

@media (max-width: 47.5rem) {
  .sidebar {
    position: fixed;
    inset: 0 auto 0 0;
    z-index: 12;
    height: 100dvh;
    transform: translateX(-100%);
    transition: transform 100ms ease-in;
  }

  .sidebar.open {
    transform: none;
  }
}
</style>
