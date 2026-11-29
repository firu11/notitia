<script setup lang="ts">
import { ref, useTemplateRef, watch } from 'vue';
import { Download, Menu, Trash2 } from '@lucide/vue';
import { name } from '../lib/pages';

const props = defineProps<{ path: string; busy: boolean }>();
const emit = defineEmits<{ rename: [name: string]; download: []; remove: []; toggleSidebar: []; done: [] }>();
const filename = ref('');
const input = useTemplateRef('input');

const reset = () => {
  filename.value = name(props.path);
};
watch(() => props.path, reset, { immediate: true });

function rename() {
  if (filename.value !== name(props.path)) emit('rename', filename.value);
}

function done() {
  input.value?.blur();
  emit('done');
}

function cancel() {
  reset();
  input.value?.blur();
}

defineExpose({
  focusName() {
    input.value?.focus();
    input.value?.select();
  },
});
</script>

<template>
  <header class="page-header">
    <div class="bar">
      <button class="icon-button quiet menu" aria-label="Toggle pages" @click="emit('toggleSidebar')"><Menu aria-hidden="true" /></button>
      <template v-if="path">
        <input ref="input" v-model="filename" class="filename quiet" aria-label="Filename" spellcheck="false" @blur="rename" @keydown.enter.prevent="done" @keydown.esc="cancel" />
        <button class="icon-button quiet" aria-label="Download" @click="emit('download')"><Download aria-hidden="true" /></button>
        <button class="icon-button quiet delete" aria-label="Delete" :disabled="busy" @click="emit('remove')"><Trash2 aria-hidden="true" /></button>
      </template>
    </div>
  </header>
</template>

<style scoped>
/* reserve the same gutter as the scrolling editor so both center identically */
.page-header {
  overflow: hidden;
  scrollbar-gutter: stable both-edges;
}

.bar {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  max-width: var(--editor-width);
  min-height: 3.625rem;
  margin: 0 auto;
  padding: 0.75rem 1.75rem 0.75rem 5.5rem;
}

.filename {
  flex: 1;
  padding-inline: 0;
  font-family: var(--mono);
  font-size: 1.25rem;
  font-weight: 600;
  height: 2.5rem;

  &:hover,
  &:focus {
    background: transparent;
  }
}

.delete {
  color: var(--red);
}

.menu {
  display: none;
}

@media (max-width: 47.5rem) {
  .bar {
    padding: 0.625rem 1rem;
  }

  /* align the filename with the editor's 4.5rem text start */
  .menu {
    display: inline-grid;
    margin-right: 1.25rem;
  }
}
</style>
