import { reactive, watchEffect } from 'vue';
import { Moon, Sun, SunMoon } from '@lucide/vue';

const defaults = { theme: 'dark', palette: 'neutral', width: 'medium', font: 'plex', size: 'medium', spellcheck: true };

export const themes = { dark: Moon, light: Sun, system: SunMoon };

// settings belong to this browser; data attributes on the root element drive the CSS
export const settings = reactive<typeof defaults>({ ...defaults, ...JSON.parse(localStorage.getItem('settings') ?? '{}') });

watchEffect(() => {
  localStorage.setItem('settings', JSON.stringify(settings));
  Object.assign(document.documentElement.dataset, {
    theme: settings.theme,
    palette: settings.palette,
    width: settings.width,
    font: settings.font,
    size: settings.size,
  });
});

// cycleTheme switches to the next theme in the settings order
export function cycleTheme() {
  const names = Object.keys(themes);
  settings.theme = names[(names.indexOf(settings.theme) + 1) % names.length];
}
