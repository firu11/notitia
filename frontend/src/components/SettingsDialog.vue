<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'
import { Download, LogOut, X } from '@lucide/vue'
import { settings, themes } from '../lib/settings'

defineProps<{ pending: number }>()
const emit = defineEmits<{ export: []; forget: [] }>()
const open = defineModel<boolean>('open', { required: true })
const dialog = useTemplateRef('dialog')

const choices = [
  { key: 'theme', label: 'Theme', options: ['dark', 'light', 'system'] },
  { key: 'palette', label: 'Color', options: ['neutral', 'blue', 'red'] },
  { key: 'width', label: 'Editor width', options: ['narrow', 'medium', 'wide'] },
] as const

watch(open, value => {
  if (value) dialog.value?.showModal()
  else dialog.value?.close()
})

function forget() {
  if (!confirm('Sign out and delete the offline copy from this browser? Notes on the server are kept.')) return
  open.value = false
  emit('forget')
}
</script>

<template>
  <!-- a click on the dialog itself, not its content, is a click on the backdrop -->
  <dialog ref="dialog" aria-labelledby="settings-title" @close="open = false" @click.self="open = false">
    <div class="content">
      <header>
        <h1 id="settings-title">Settings</h1>
        <button class="icon-button quiet" aria-label="Close" title="Close" @click="open = false"><X aria-hidden="true" /></button>
      </header>

      <section v-for="{ key, label, options } in choices" :key="key" class="setting" role="group" :aria-label="label">
        <span>{{ label }}</span>
        <div class="segmented">
          <button
            v-for="option in options"
            :key="option"
            class="quiet"
            :aria-pressed="settings[key] === option"
            @click="settings[key] = option"
          >
            <component :is="themes[option as keyof typeof themes]" v-if="key === 'theme'" aria-hidden="true" />
            <span v-else-if="key === 'palette'" class="swatch" :data-palette="option" />
            {{ option }}
          </button>
        </div>
      </section>

      <label class="check"><input v-model="settings.spellcheck" type="checkbox" />Spellcheck</label>

      <hr />

      <button class="action" @click="emit('export')"><Download aria-hidden="true" />Export all notes</button>
      <button class="action danger" :disabled="pending > 0" @click="forget"><LogOut aria-hidden="true" />Sign out &amp; forget device</button>
      <small>{{ pending ? `Sync ${pending} pending change${pending > 1 ? 's' : ''} before forgetting this device.` : 'Removes the encrypted offline copy from this browser.' }}</small>
    </div>
  </dialog>
</template>

<style scoped>
.content {
  display: grid;
  gap: .875rem;
  padding: 1rem;
  font-size: .8125rem;
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: -.25rem -.25rem 0 0;
}

h1 {
  font-size: 1rem;
}

.setting {
  display: grid;
  gap: .375rem;
}

.segmented {
  display: flex;
  gap: .125rem;
  padding: .125rem;
  border-radius: .25rem;
  background: var(--sidebar);
}

.segmented button {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: .375rem;
  color: var(--muted);
  text-transform: capitalize;
}

.segmented [aria-pressed="true"] {
  background: var(--control);
  color: var(--ink);
}

.segmented .lucide {
  width: .875rem;
  height: .875rem;
}

.swatch {
  width: .625rem;
  height: .625rem;
  border-radius: 50%;
  background: oklch(65% calc(var(--surface) * 8) var(--hue));
}

.check {
  display: flex;
  align-items: center;
  gap: .5rem;
  cursor: pointer;
}

hr {
  width: 100%;
  margin: 0;
  border: 0;
  border-top: 1px solid var(--line);
}

.action {
  display: flex;
  align-items: center;
  gap: .5rem;
}

.action .lucide {
  width: .875rem;
  height: .875rem;
}

.danger {
  color: var(--red);
}

small {
  margin-top: -.5rem;
  line-height: 1.5;
}
</style>
