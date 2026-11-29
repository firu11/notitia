<script setup lang="ts">
import { Trash2 } from '@lucide/vue';
import ModalDialog from './ModalDialog.vue';

defineProps<{ path: string }>();
const emit = defineEmits<{ remove: [] }>();
const open = defineModel<boolean>('open', { required: true });

function remove() {
  open.value = false;
  emit('remove');
}
</script>

<template>
  <ModalDialog v-model:open="open" title="Delete">
    <p>
      Delete <code>{{ path }}</code>?
    </p>
    <button class="action danger" @click="remove"><Trash2 aria-hidden="true" />Delete page</button>
  </ModalDialog>
</template>

<style scoped>
p {
  margin: 0;
  line-height: 1.5;
}

code {
  font-family: var(--mono);
  word-break: break-all;
}
</style>
