<script setup lang="ts">
import { X } from '@lucide/vue'

defineProps<{ error?: boolean; dismissible?: boolean }>()
const emit = defineEmits<{ dismiss: [] }>()
</script>

<template>
  <div class="banner" :class="{ error }" :role="error ? 'alert' : 'status'">
    <slot />
    <button v-if="dismissible" class="icon-button quiet" aria-label="Dismiss" @click="emit('dismiss')"><X aria-hidden="true" /></button>
  </div>
</template>

<style scoped>
.banner {
  padding: .625rem 1.125rem;
  background: #2a3039;
  color: var(--accent);
  font-size: .8125rem;
  line-height: 1.6;
}

.error {
  background: #39282b;
  color: #edb1b1;
}
</style>
