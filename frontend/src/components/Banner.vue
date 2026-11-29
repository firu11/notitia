<script setup lang="ts">
import { X } from '@lucide/vue';

defineProps<{ error?: boolean; dismissible?: boolean }>();
const emit = defineEmits<{ dismiss: [] }>();
</script>

<template>
  <div class="banner" :class="{ error }" :role="error ? 'alert' : 'status'">
    <slot />
    <button v-if="dismissible" class="icon-button quiet" aria-label="Dismiss" @click="emit('dismiss')"><X aria-hidden="true" /></button>
  </div>
</template>

<style scoped>
.banner {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.625rem 1.125rem;
  background: var(--info);
  color: var(--accent);
  font-size: 0.8125rem;
  line-height: 1.6;
}

/* the dismiss button sits at the far end */
.icon-button {
  margin-left: auto;
}

.error {
  background: var(--danger-background);
  color: var(--danger);
}
</style>
