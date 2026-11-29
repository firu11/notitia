<script setup lang="ts">
import { Download, LogOut } from '@lucide/vue';
import { settings, themes } from '../lib/settings';
import ModalDialog from './ModalDialog.vue';

defineProps<{ pending: number }>();
const emit = defineEmits<{ export: []; forget: [] }>();
const open = defineModel<boolean>('open', { required: true });

const choices = [
  { key: 'theme', label: 'Theme', options: ['dark', 'light', 'system'] },
  { key: 'palette', label: 'Color', options: ['neutral', 'blue', 'red'] },
  { key: 'width', label: 'Editor width', options: ['narrow', 'medium', 'wide'] },
  { key: 'font', label: 'Font', options: ['plex', 'jetbrains', 'cascadia'] },
  { key: 'size', label: 'Text size', options: ['small', 'medium', 'large'] },
] as const;

const fonts: Record<string, string> = { plex: 'IBM Plex', jetbrains: 'JetBrains', cascadia: 'Cascadia' };

function forget() {
  if (!confirm('Sign out and delete the offline copy from this browser? Notes on the server are kept.')) return;
  open.value = false;
  emit('forget');
}
</script>

<template>
  <ModalDialog v-model:open="open" title="Settings">
    <section v-for="{ key, label, options } in choices" :key="key" class="setting" role="group" :aria-label="label">
      <span>{{ label }}</span>
      <div class="segmented">
        <button v-for="option in options" :key="option" class="quiet" :aria-pressed="settings[key] === option" @click="settings[key] = option">
          <component :is="themes[option as keyof typeof themes]" v-if="key === 'theme'" aria-hidden="true" />
          <span v-else-if="key === 'palette'" class="swatch" :data-palette="option" />
          <span v-if="key === 'font'" class="font" :data-font="option">{{ fonts[option] }}</span>
          <template v-else>{{ option }}</template>
        </button>
      </div>
    </section>

    <label class="check"><input v-model="settings.spellcheck" type="checkbox" />Spellcheck</label>

    <hr />

    <button class="action" @click="emit('export')"><Download aria-hidden="true" />Export all notes</button>
    <button class="action danger" :disabled="pending > 0" @click="forget"><LogOut aria-hidden="true" />Sign out &amp; forget device</button>
    <small>{{ pending ? `Sync ${pending} pending change${pending > 1 ? 's' : ''} before forgetting this device.` : 'Removes the encrypted offline copy from this browser.' }}</small>
  </ModalDialog>
</template>

<style scoped>
.setting {
  display: grid;
  gap: 0.375rem;
}

.segmented {
  display: flex;
  gap: 0.125rem;
  padding: 0.125rem;
  border-radius: 0.25rem;
  background: var(--sidebar);
}

.segmented button {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  color: var(--muted);
  text-transform: capitalize;
}

.segmented [aria-pressed='true'] {
  background: var(--control);
  color: var(--ink);
}

.segmented .lucide {
  width: 0.875rem;
  height: 0.875rem;
}

.swatch {
  width: 0.625rem;
  height: 0.625rem;
  border-radius: 50%;
  background: oklch(65% calc(var(--tint) * 1.5) var(--hue));
}

.font {
  font-family: var(--editor-font);
  text-transform: none;
}

.check {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
}

small {
  margin-top: -0.5rem;
  line-height: 1.5;
}
</style>
