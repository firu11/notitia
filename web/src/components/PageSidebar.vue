<script setup lang="ts">
import { computed, ref } from 'vue'
import { Plus } from '@lucide/vue'
import { name, type LocalPage } from '../lib/pages'

const props = defineProps<{ pages: LocalPage[]; selected: string; busy: boolean; open: boolean }>()
const emit = defineEmits<{ select: [path: string]; create: []; forget: [] }>()
const search = ref('')

// pages grouped by directory, root first; pages arrive sorted by path
const folders = computed(() => {
  const query = search.value.toLowerCase()
  const groups = Map.groupBy(
    props.pages.filter(page => page.path.toLowerCase().includes(query)),
    page => page.path.slice(0, Math.max(page.path.lastIndexOf('/'), 0)),
  )
  return [...groups].sort(([a], [b]) => a.localeCompare(b))
})
</script>

<template>
  <aside class="sidebar" :class="{ open }" aria-label="Pages">
    <div class="tools">
      <input v-model="search" type="search" aria-label="Find a page" placeholder="Find a page…" />
      <button class="icon-button" aria-label="New page" title="New page" :disabled="busy" @click="emit('create')"><Plus aria-hidden="true" /></button>
    </div>
    <nav class="page-list" aria-label="Notebook files">
      <section v-for="[dir, entries] in folders" :key="dir">
        <h2 v-if="dir" class="folder">{{ dir }}/</h2>
        <button
          v-for="page in entries"
          :key="page.path"
          class="page quiet"
          :aria-current="page.path === selected ? 'page' : undefined"
          :disabled="busy"
          :title="page.path"
          @click="emit('select', page.path)"
        >
          <span class="page-name">{{ name(page.path.split('/').pop()!) }}</span>
          <span v-if="page.dirty" class="dirty" aria-label="Pending sync" />
        </button>
      </section>
      <p v-if="!folders.length" class="empty">{{ search ? 'No matching pages.' : 'Start with a new page.' }}</p>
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
  width: 220px;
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

.page-list section {
  margin-bottom: 10px;
}

.folder {
  margin: 10px 8px 4px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 400;
  overflow-wrap: anywhere;
}

.page {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: auto;
  padding: 5px 8px;
  margin: 1px 0;
  text-align: left;
}

.page[aria-current="page"] {
  background: var(--control);
}

.page-name {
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
