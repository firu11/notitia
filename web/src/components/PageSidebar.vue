<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { ChevronRight, Plus } from '@lucide/vue'
import { name, type LocalPage } from '../lib/pages'

const props = defineProps<{ pages: LocalPage[]; selected: string; busy: boolean; open: boolean }>()
const emit = defineEmits<{ select: [path: string]; create: []; forget: [] }>()
const search = ref('')
const collapsed = reactive(new Set<string>())

interface Folder { folders: Map<string, Folder>; pages: LocalPage[] }
type Row = { depth: number; label: string } & ({ folder: string } | { page: LocalPage })

// rows flattens the directory tree, folders before pages; pages arrive sorted by path
const rows = computed(() => {
  const query = search.value.toLowerCase()
  const root: Folder = { folders: new Map(), pages: [] }
  for (const page of props.pages) {
    if (!page.path.toLowerCase().includes(query)) continue
    let folder = root
    for (const part of page.path.split('/').slice(0, -1)) {
      if (!folder.folders.has(part)) folder.folders.set(part, { folders: new Map(), pages: [] })
      folder = folder.folders.get(part)!
    }
    folder.pages.push(page)
  }
  const rows: Row[] = []
  const walk = (folder: Folder, prefix: string, depth: number) => {
    for (const [label, child] of [...folder.folders].sort(([a], [b]) => a.localeCompare(b))) {
      const path = prefix + label
      rows.push({ depth, label, folder: path })
      // searching shows every match, even inside collapsed folders
      if (query || !collapsed.has(path)) walk(child, `${path}/`, depth + 1)
    }
    for (const page of folder.pages) rows.push({ depth, label: name(page.path.slice(prefix.length)), page })
  }
  walk(root, '', 0)
  return rows
})

function toggle(folder: string) {
  if (!collapsed.delete(folder)) collapsed.add(folder)
}
</script>

<template>
  <aside class="sidebar" :class="{ open }" aria-label="Pages">
    <div class="tools">
      <input v-model="search" type="search" aria-label="Find a page" placeholder="Find a page…" />
      <button class="icon-button" aria-label="New page" title="New page" :disabled="busy" @click="emit('create')"><Plus aria-hidden="true" /></button>
    </div>
    <nav class="page-list" aria-label="Notebook files">
      <template v-for="row in rows" :key="'folder' in row ? row.folder + '/' : row.page.path">
        <button
          v-if="'folder' in row"
          class="row quiet"
          :style="{ '--depth': row.depth }"
          :aria-expanded="search ? true : !collapsed.has(row.folder)"
          :title="row.folder"
          @click="toggle(row.folder)"
        >
          <ChevronRight class="chevron" aria-hidden="true" />
          <span class="label">{{ row.label }}</span>
        </button>
        <button
          v-else
          class="row page quiet"
          :style="{ '--depth': row.depth }"
          :aria-current="row.page.path === selected ? 'page' : undefined"
          :disabled="busy"
          :title="row.page.path"
          @click="emit('select', row.page.path)"
        >
          <span class="label">{{ row.label }}</span>
          <span v-if="row.page.dirty" class="dirty" aria-label="Pending sync" />
        </button>
      </template>
      <p v-if="!rows.length" class="empty">{{ search ? 'No matching pages.' : 'Start with a new page.' }}</p>
    </nav>
    <footer>
      <button class="quiet" @click="emit('forget')">Sign out &amp; forget device</button>
    </footer>
  </aside>
</template>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  width: 260px;
  padding: 12px 8px;
  background: var(--sidebar);
  font-size: 13px;
}

.tools {
  display: flex;
  gap: 4px;
  margin-bottom: 14px;
}

.tools input {
  padding-inline: 8px;
}

.page-list {
  flex: 1;
  overflow-y: auto;
}

.row {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  height: auto;
  padding: 4px 8px 4px calc(8px + var(--depth) * 14px);
  margin: 1px 0;
  text-align: left;
}

/* align page names with folder names at the same depth */
.page {
  padding-left: calc(26px + var(--depth) * 14px);
}

.page[aria-current="page"] {
  background: var(--control);
}

.chevron {
  flex-shrink: 0;
  width: 14px;
  height: 14px;
  color: var(--muted);
  transition: transform .1s;
}

[aria-expanded="true"] .chevron {
  transform: rotate(90deg);
}

.label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dirty {
  flex-shrink: 0;
  width: 4px;
  height: 4px;
  margin-left: auto;
  border-radius: 50%;
  background: #c3ab7e;
}

footer {
  padding-top: 12px;
  color: var(--muted);
  font-size: 11px;
}

.empty {
  padding: 8px;
  font-size: 12px;
}

@media (max-width: 760px) {
  .sidebar {
    position: fixed;
    inset: 0 auto 0 0;
    z-index: 12;
    height: 100dvh;
    transform: translateX(-100%);
  }

  .sidebar.open {
    transform: none;
  }
}
</style>
