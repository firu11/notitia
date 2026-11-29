<script setup lang="ts">
import { nextTick, shallowRef, useTemplateRef, type Component } from 'vue';

export interface MenuItem {
  label: string;
  icon: Component;
  action: () => void;
  danger?: boolean;
}

const menu = useTemplateRef('menu');
const items = shallowRef<MenuItem[]>([]);

function run(item: MenuItem) {
  menu.value?.hidePopover();
  item.action();
}

defineExpose({
  // show opens the menu at the pointer, kept inside the viewport
  async show(event: MouseEvent, next: MenuItem[]) {
    event.preventDefault();
    items.value = next;
    await nextTick();
    const el = menu.value!;
    el.togglePopover(true);
    const { width, height } = el.getBoundingClientRect();
    el.style.left = `${Math.min(event.clientX, innerWidth - width)}px`;
    el.style.top = `${Math.min(event.clientY, innerHeight - height)}px`;
    el.querySelector('button')?.focus();
  },
});
</script>

<template>
  <div ref="menu" popover role="menu" class="context-menu">
    <button v-for="item in items" :key="item.label" role="menuitem" class="quiet" :class="{ danger: item.danger }" @click="run(item)">
      <component :is="item.icon" aria-hidden="true" />{{ item.label }}
    </button>
  </div>
</template>

<style scoped>
.context-menu {
  inset: auto;
  min-width: 10rem;
  margin: 0;
  padding: 0.25rem;
  border: 1px solid var(--line);
  border-radius: 0.25rem;
  background: var(--background);
  color: var(--ink);
  font-size: 0.8125rem;
}

button {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  text-align: left;
}

.lucide {
  width: 0.875rem;
  height: 0.875rem;
}
</style>
