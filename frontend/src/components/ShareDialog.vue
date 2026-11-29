<script setup lang="ts">
import { ref } from 'vue';
import { Check, Copy, Link, Link2Off } from '@lucide/vue';
import ModalDialog from './ModalDialog.vue';

const props = defineProps<{ url: string }>();
const emit = defineEmits<{ share: []; unshare: [] }>();
const open = defineModel<boolean>('open', { required: true });
const copied = ref(false);

async function copy() {
  await navigator.clipboard.writeText(props.url);
  copied.value = true;
  setTimeout(() => (copied.value = false), 1500);
}
</script>

<template>
  <ModalDialog v-model:open="open" title="Share">
    <template v-if="url">
      <div class="link">
        <input :value="url" readonly aria-label="Public link" spellcheck="false" @focus="($event.target as HTMLInputElement).select()" />
        <button class="icon-button" :aria-label="copied ? 'Copied' : 'Copy link'" :title="copied ? 'Copied' : 'Copy link'" @click="copy">
          <Check v-if="copied" aria-hidden="true" />
          <Copy v-else aria-hidden="true" />
        </button>
      </div>
      <small>Anyone with this link can <b>read</b> this page but not edit it. The link works once the page syncs and <b>changes</b> if you rename the page.</small>
      <hr />
      <button class="action danger" @click="emit('unshare')"><Link2Off aria-hidden="true" />Stop sharing</button>
    </template>
    <template v-else>
      <p>Anyone with a public link can <b>read</b> this page, not edit it.</p>
      <button class="action" @click="emit('share')"><Link aria-hidden="true" />Create public link</button>
    </template>
  </ModalDialog>
</template>

<style scoped>
.link {
  display: flex;
  gap: 0.25rem;
}

input {
  font-family: var(--mono);
}

p {
  margin: 0;
}

small {
  margin-top: -0.5rem;
}

.icon-button .lucide {
  width: 0.875rem;
  height: 0.875rem;
}
</style>
