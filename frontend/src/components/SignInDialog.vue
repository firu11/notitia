<script setup lang="ts">
import { useTemplateRef, watch } from 'vue';
import type { Login } from '../api/types';
import Banner from './Banner.vue';
import LoginForm from './LoginForm.vue';

defineProps<{ busy: boolean; error: string }>();
const emit = defineEmits<{ login: [credentials: Login] }>();
const open = defineModel<boolean>('open', { required: true });
const dialog = useTemplateRef('dialog');

watch(open, (value) => {
  if (value) dialog.value?.showModal();
  else dialog.value?.close();
});
</script>

<template>
  <dialog ref="dialog" aria-label="Sign in to sync" @close="open = false">
    <Banner v-if="error" error>{{ error }}</Banner>
    <LoginForm reconnect :busy="busy" @login="emit('login', $event)" @cancel="open = false" />
  </dialog>
</template>
