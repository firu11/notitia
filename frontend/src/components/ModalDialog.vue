<script setup lang="ts">
import { useId, useTemplateRef, watch } from 'vue';
import { X } from '@lucide/vue';

defineProps<{ title: string }>();
const open = defineModel<boolean>('open', { required: true });
const dialog = useTemplateRef('dialog');
const id = useId();

watch(open, (value) => {
  if (value) dialog.value?.showModal();
  else dialog.value?.close();
});
</script>

<template>
  <!-- a click on the dialog itself, not its content, is a click on the backdrop -->
  <dialog ref="dialog" :aria-labelledby="id" @close="open = false" @click.self="open = false">
    <div class="content">
      <header>
        <h1 :id="id">{{ title }}</h1>
        <button class="icon-button quiet" aria-label="Close" title="Close" @click="open = false"><X aria-hidden="true" /></button>
      </header>
      <slot />
    </div>
  </dialog>
</template>

<style scoped>
.content {
  display: grid;
  gap: 0.875rem;
  padding: 1rem;
  font-size: 0.8125rem;
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: -0.25rem -0.25rem 0 0;
}

h1 {
  font-size: 1rem;
}
</style>
