<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'
import type { Login } from '../api/types'
import Banner from './Banner.vue'
import LoginForm from './LoginForm.vue'

defineProps<{ busy: boolean; error: string }>()
const emit = defineEmits<{ login: [credentials: Login] }>()
const open = defineModel<boolean>('open', { required: true })
const dialog = useTemplateRef('dialog')

watch(open, value => {
  if (value) dialog.value?.showModal()
  else dialog.value?.close()
})
</script>

<template>
  <dialog ref="dialog" aria-label="Sign in to sync" @close="open = false">
    <Banner v-if="error" error>{{ error }}</Banner>
    <LoginForm reconnect :busy="busy" @login="emit('login', $event)" @cancel="open = false" />
  </dialog>
</template>

<style scoped>
dialog {
  width: min(23.75rem, calc(100vw - 2rem));
  padding: 0;
  border: 1px solid var(--line);
  background: var(--background);
  color: var(--ink);
}

dialog::backdrop {
  background: #0008;
}
</style>
