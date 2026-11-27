<script setup lang="ts">
import { computed, ref } from 'vue'
import { Plus } from '@lucide/vue'
import type { LocalPage } from '../lib/vault'

const props = defineProps<{ pages: LocalPage[]; selected: string; saving: number; open: boolean }>()
const emit = defineEmits<{ select: [path: string]; create: []; forget: [] }>()
const search = ref('')
const groups = computed(() => {
  const result = new Map<string, LocalPage[]>()
  for (const page of props.pages) {
    if (!page.path.toLowerCase().includes(search.value.toLowerCase())) continue
    const dir = page.path.includes('/') ? page.path.slice(0, page.path.lastIndexOf('/')) : ''
    if (!result.has(dir)) result.set(dir, [])
    result.get(dir)!.push(page)
  }
  return [...result.entries()].sort(([a], [b]) => a.localeCompare(b))
})
</script>

<template>
  <aside class="sidebar" :class="{ open }" aria-label="Pages">
    <div class="sidebar-tools">
      <input v-model="search" type="search" aria-label="Find a page" placeholder="Find a page…" />
      <button class="icon-button" aria-label="New page" title="New page" :disabled="saving > 0" @click="emit('create')"><Plus aria-hidden="true" /></button>
    </div>
    <nav class="page-list" aria-label="Notebook files">
      <section v-for="[dir, entries] in groups" :key="dir">
        <h2 v-if="dir" class="folder-label">{{ dir }}/</h2>
        <button v-for="page in entries" :key="page.path" class="page-item quiet" :aria-current="selected === page.path ? 'page' : undefined" :disabled="saving > 0" :title="page.path" @click="emit('select', page.path)">
          <span class="page-name">{{ page.path.split('/').at(-1)?.slice(0, -3) }}</span>
          <span v-if="page.dirty" class="dirty-dot" aria-label="Pending sync" />
        </button>
      </section>
      <p v-if="!groups.length" class="empty-sidebar">{{ search ? 'No matching pages.' : 'Start with a new page.' }}</p>
    </nav>
    <div class="sidebar-footer">
      <button class="quiet" @click="emit('forget')">Sign out &amp; forget device</button>
    </div>
  </aside>
</template>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  width: 220px;
  padding: 12px 8px;
  background: var(--sidebar);
  font-size: 13px;
}

.sidebar-tools {
  display: flex;
  gap: 4px;
  margin-bottom: 14px;
}

.sidebar-tools input {
  padding-inline: 8px;
}

.page-list {
  flex: 1;
  overflow-y: auto;
}

.page-list section {
  margin-bottom: 10px;
}

.folder-label {
  margin: 10px 8px 4px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 400;
  overflow-wrap: anywhere;
}

.page-item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: auto;
  padding: 5px 8px;
  margin: 1px 0;
  text-align: left;
}

.page-item[aria-current="page"] {
  background: var(--control);
}

.page-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dirty-dot {
  flex-shrink: 0;
  width: 4px;
  height: 4px;
  margin-left: auto;
  border-radius: 50%;
  background: #c3ab7e;
}

.sidebar-footer {
  padding-top: 12px;
  color: var(--muted);
  font-size: 11px;
}

.empty-sidebar {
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
