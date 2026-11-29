import { createApp } from 'vue';
import Notebook from './components/Notebook.vue';
import SharedPage from './components/SharedPage.vue';
import './lib/settings';
import './assets/fonts/fonts.css';
import './style.css';

// ?share= links open one page read-only, without the notebook or its vault
createApp(new URLSearchParams(location.search).has('share') ? SharedPage : Notebook).mount('#app');

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(console.error);
}
