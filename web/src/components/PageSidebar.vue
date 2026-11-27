<script setup lang="ts">
import { computed, ref } from 'vue'
import type { LocalPage } from '../lib/vault'

const props = defineProps<{ pages: LocalPage[]; selected: string; saving: number }>()
const emit = defineEmits<{ select: [path: string]; create: [path: string]; forget: [] }>()
const search = ref('')
const newPath = ref('')
const creating = ref(false)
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
function create() {
  if (!newPath.value.trim()) return
  emit('create', newPath.value)
  newPath.value = ''
  creating.value = false
}
</script>

<template>
  <aside class="sidebar" aria-label="Pages">
    <div class="sidebar-heading"><span class="wordmark">notes<span>.</span></span><span class="page-count">{{ pages.length }}</span></div>
    <label class="search-label"><span class="sr-only">Find a page</span><input v-model="search" type="search" placeholder="Find a page…" /></label>
    <button class="new-page" @click="creating = !creating"><span aria-hidden="true">＋</span> New page</button>
    <form v-if="creating" class="new-page-form" @submit.prevent="create">
      <label>Page path<input v-model="newPath" placeholder="Projects/Idea.md" aria-label="New page path" autofocus required /></label>
      <button class="primary" type="submit">Create</button>
      <small>Use / to put a page in a folder.</small>
    </form>
    <nav class="page-list" aria-label="Notebook files">
      <section v-for="[dir, entries] in groups" :key="dir">
        <h2 v-if="dir" class="folder-label"><span aria-hidden="true">▱</span> {{ dir }}</h2>
        <button v-for="page in entries" :key="page.path" class="page-item" :class="{ selected: selected === page.path }" :aria-current="selected === page.path ? 'page' : undefined" :disabled="saving > 0" :title="page.path" @click="emit('select', page.path)">
          <span class="file-icon" aria-hidden="true">≡</span>
          <span class="page-name">{{ page.path.split('/').at(-1)?.slice(0, -3) }}</span>
          <span v-if="page.dirty" class="dirty-dot" aria-label="Pending sync" />
        </button>
      </section>
      <p v-if="!groups.length" class="empty-sidebar">{{ search ? 'No matching pages.' : 'Start with a new page.' }}</p>
    </nav>
    <div class="sidebar-footer">
      <span>Plain files. Yours to keep.</span>
      <button @click="emit('forget')">Sign out &amp; forget device</button>
    </div>
  </aside>
</template>
