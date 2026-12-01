import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';

let publicDir = '';

export default defineConfig({
  plugins: [
    vue(),
    {
      name: 'offline-shell',
      configResolved(config) {
        publicDir = config.publicDir;
      },
      generateBundle(_, bundle) {
        // public files such as the favicon are copied as-is, outside the bundle
        const files = ['/', ...[...readdirSync(publicDir), ...Object.keys(bundle)].map((name) => '/' + name)];
        const version = JSON.stringify(createHash('sha256').update(files.join('|')).digest('hex').slice(0, 16));
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: `
const files = ${JSON.stringify(files)};
const cacheName = 'notes-shell-' + ${version};
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('notes-shell-') && key !== cacheName).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  // page URLs such as /school all open the cached app shell
  const path = files.includes(url.pathname) ? url.pathname : event.request.mode === 'navigate' ? '/' : '';
  if (!path) return;
  // the shell comes from the network while online so a new build shows on a normal reload;
  // hashed assets never change, so the cache can answer them first
  event.respondWith(caches.open(cacheName).then(async cache =>
    path === '/'
      ? fetch(event.request).catch(() => cache.match('/'))
      : await cache.match(path) || fetch(event.request)
  ));
});
`,
        });
      },
    },
  ],
  server: { proxy: { '/api': 'http://localhost:8080' } },
});
