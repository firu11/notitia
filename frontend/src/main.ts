import { createApp } from 'vue';
import Notebook from './components/Notebook.vue';
import './lib/settings';
import './style.css';

createApp(Notebook).mount('#app');

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(console.error);
}
