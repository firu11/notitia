<script setup lang="ts">
import { ref, useTemplateRef, watch } from 'vue'
import { Ellipsis, Menu } from '@lucide/vue'
import { name } from '../lib/pages'

const props = defineProps<{ path: string; busy: boolean }>()
const emit = defineEmits<{ rename: [name: string]; download: []; remove: []; toggleSidebar: [] }>()
const filename = ref('')
const input = useTemplateRef('input')

const reset = () => { filename.value = name(props.path) }
watch(() => props.path, reset, { immediate: true })

function rename() {
  if (filename.value !== name(props.path)) emit('rename', filename.value)
}

function cancel() {
  reset()
  input.value?.blur()
}

defineExpose({
  focusName() {
    input.value?.focus()
    input.value?.select()
  },
})
</script>

<template>
  <header class="page-header">
    <button class="icon-button quiet menu" aria-label="Toggle pages" @click="emit('toggleSidebar')"><Menu aria-hidden="true" /></button>
    <template v-if="path">
      <input
        ref="input"
        v-model="filename"
        class="filename quiet"
        aria-label="Filename"
        spellcheck="false"
        @blur="rename"
        @keydown.enter="input?.blur()"
        @keydown.esc="cancel"
      />
      <details class="actions">
        <summary class="icon-button quiet" aria-label="Page actions" title="Page actions"><Ellipsis aria-hidden="true" /></summary>
        <div class="menu-items">
          <button class="quiet" @click="emit('download')">Download</button>
          <button class="quiet delete" :disabled="busy" @click="emit('remove')">Delete</button>
        </div>
      </details>
    </template>
  </header>
</template>

<style scoped>
.page-header {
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

.actions {
  position: relative;
}

.menu-items {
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

.menu-items button {
  text-align: left;
}

.delete {
  color: var(--syntax);
}

.menu {
  display: none;
}

@media (max-width: 760px) {
  .page-header {
    padding: 10px 16px;
  }

  .menu {
    display: inline-grid;
  }
}
</style>
