<script setup lang="ts">
import { ref } from 'vue';
import type { Login } from '../api/types';

defineProps<{ busy: boolean; reconnect?: boolean }>();
const emit = defineEmits<{ login: [credentials: Login]; cancel: [] }>();
const username = ref('');
const password = ref('');

function submit() {
  emit('login', { username: username.value, password: password.value });
  password.value = '';
}
</script>

<template>
  <section class="login-panel" aria-labelledby="login-title">
    <h1 id="login-title">{{ reconnect ? 'Sign in to sync' : 'Sign in' }}</h1>
    <p v-if="reconnect">Your notes are still available on this device.</p>
    <form @submit.prevent="submit">
      <label>Username<input v-model="username" name="username" autocomplete="username" required autofocus /></label>
      <label>Password<input v-model="password" name="password" type="password" autocomplete="current-password" required /></label>
      <button :disabled="busy">{{ busy ? 'Signing in…' : 'Sign in' }}</button>
      <button v-if="reconnect" type="button" @click="emit('cancel')">Keep working offline</button>
    </form>
    <small>This device remembers your encrypted offline notebook. Only sign in on a device you trust.</small>
  </section>
</template>

<style scoped>
.login-panel {
  width: min(100%, 23.75rem);
  padding: 1.5rem;
}

form {
  margin: 1.5rem 0;
}

button {
  justify-self: center;
}

small {
  display: block;
}
</style>
