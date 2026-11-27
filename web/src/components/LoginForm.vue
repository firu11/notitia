<script setup lang="ts">
import { ref } from 'vue'
import type { Login } from '../api/types'

defineProps<{ reconnect?: boolean; busy: boolean }>()
const emit = defineEmits<{ login: [credentials: Login]; cancel: [] }>()
const username = ref('')
const password = ref('')
function submit() {
  emit('login', { username: username.value, password: password.value })
  password.value = ''
}
</script>

<template>
  <section class="login-panel" aria-labelledby="login-title">
    <div class="brand-mark" aria-hidden="true">n.</div>
    <h1 id="login-title">{{ reconnect ? 'Reconnect your notebook' : 'A place for your thoughts.' }}</h1>
    <p>{{ reconnect ? 'Your notes are still available on this device. Sign in to sync with the server.' : 'Your notes. Plain Markdown. On your own server.' }}</p>
    <form @submit.prevent="submit">
      <label>Username<input v-model="username" name="username" autocomplete="username" required autofocus /></label>
      <label>Password<input v-model="password" name="password" type="password" autocomplete="current-password" required /></label>
      <button class="primary" :disabled="busy" type="submit">{{ busy ? 'Signing in…' : 'Open notebook' }}</button>
      <button v-if="reconnect" type="button" @click="emit('cancel')">Keep working offline</button>
    </form>
    <small>This device remembers your encrypted offline notebook. Only sign in on a device you trust.</small>
  </section>
</template>
