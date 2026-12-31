import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import type { Login } from '../api/types';
import { APIError, api } from '../lib/http';
import { INDEX, conflictCopy, pageURL, urlPage, type LocalPage } from '../lib/pages';
import { merge, synchronize } from '../lib/sync';
import { renameLinks } from '../editor/wikiLinks';
import { withVault, type Workspace } from '../lib/vault';

const SAVED = 'Saved on this device';
const OFFLINE = 'Offline · saved on this device';

// useWorkspace keeps pages in the encrypted vault and syncs them to the server
export function useWorkspace() {
  const screen = ref<'loading' | 'login' | 'notebook'>('loading');
  const pages = ref<LocalPage[]>([]);
  const selected = ref('');
  const draft = ref('');
  const saving = ref(0);
  const status = ref(SAVED);
  const error = ref('');
  const notice = ref('');
  const needsLogin = ref(false);
  const signingIn = ref(false);

  const visible = computed(() => pages.value.filter((p) => !p.deleted).sort((a, b) => a.path.localeCompare(b.path)));
  const pending = computed(() => pages.value.filter((p) => p.dirty).length);

  // the server revision the draft is based on
  let base = '';
  let unsaved = false;
  let queued: { path: string; content: string } | undefined;
  let again = false;
  const syncing = ref(false);
  let syncTimer: ReturnType<typeof setTimeout> | undefined;
  let syncInterval: ReturnType<typeof setInterval> | undefined;
  let source: EventSource | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const channel = new BroadcastChannel('notitia-workspace');

  const find = (path: string) => pages.value.find((p) => p.path === path && !p.deleted);
  // missing pages fall back to the index at /
  const existing = (path: string) => (find(path) ? path : find(INDEX) ? INDEX : (visible.value[0]?.path ?? ''));

  // select shows a page and keeps the URL on it; an empty notebook keeps the requested URL for after sync
  function select(path: string) {
    const page = find(path);
    selected.value = path;
    draft.value = page?.content ?? '';
    base = page?.revision ?? '';
    if (path && location.pathname !== pageURL(path)) history.replaceState(null, '', pageURL(path));
  }

  // adopt shows pages from the vault, replacing the draft only if it has no edits in flight
  function adopt(next: LocalPage[]) {
    const untouched = find(selected.value)?.content === draft.value;
    pages.value = next;
    if (saving.value) return;
    const page = find(selected.value);
    if (!page) select(existing(urlPage(location.pathname)));
    else if (untouched || page.content === draft.value) {
      draft.value = page.content;
      base = page.revision;
    }
  }

  // open selects a page and records it in the browser history
  function open(path: string) {
    if (path !== selected.value) history.pushState(null, '', pageURL(path));
    select(path);
  }

  const navigate = () => select(existing(urlPage(location.pathname)));

  async function load() {
    await withVault(async (vault) => {
      const state = await vault.read();
      if (!state) return;
      adopt(state.pages);
      screen.value = 'notebook';
    });
  }

  async function mutate(change: (state: Workspace) => void) {
    saving.value++;
    try {
      await withVault(async (vault) => {
        const state = (await vault.read()) ?? { pages: [] };
        change(state);
        await vault.write(state);
        pages.value = state.pages;
      });
    } catch (e) {
      unsaved = true;
      error.value = `Not saved: ${message(e)}. Keep this tab open and copy your text somewhere safe.`;
      return false;
    } finally {
      saving.value--;
    }
    unsaved = false;
    status.value = SAVED;
    channel.postMessage('changed');
    clearTimeout(syncTimer);
    syncTimer = setTimeout(sync, 700);
    return true;
  }

  async function edit(content: string) {
    const path = selected.value;
    const previous = draft.value;
    const revision = base;
    draft.value = content;
    // keystrokes made while a save waits for the vault join it, so writes never queue up
    if (queued?.path === path) {
      queued.content = content;
      return;
    }
    const job = (queued = { path, content });
    await mutate((state) => {
      if (queued === job) queued = undefined;
      const { content } = job;
      const page = state.pages.find((p) => p.path === path);
      if (!page) {
        state.pages.push({ path, content, revision, dirty: true });
        return;
      }
      if (page.dirty && !page.deleted && page.content !== previous && page.content !== content) {
        state.pages.push(conflictCopy(page));
        notice.value = 'Another tab edited this page. Both versions have been kept.';
      }
      // keep the vault's revision only if it belongs to the text this edit started from
      Object.assign(page, { content, revision: page.content === previous ? page.revision : revision, dirty: true, deleted: false });
    });
    // a failed save must not keep collecting keystrokes
    if (queued === job) queued = undefined;
  }

  async function create(folder = '') {
    const prefix = folder && `${folder}/`;
    let path = `${prefix}new-note.md`;
    const created = await mutate((state) => {
      for (let n = 2; state.pages.some((p) => p.path === path); n++) path = `${prefix}new-note-${n}.md`;
      state.pages.push({ path, content: '', revision: '', dirty: true });
    });
    if (created) select(path);
    return created;
  }

  const move = (from: string, to: string) => relocate([[from, to]]);

  // moveFolder moves every page inside a folder, including nested folders
  function moveFolder(from: string, to: string) {
    const prefix = `${from}/`;
    return relocate(visible.value.filter((p) => p.path.startsWith(prefix)).map((p) => [p.path, `${to}/${p.path.slice(prefix.length)}`]));
  }

  async function relocate(moves: [from: string, to: string][]) {
    moves = moves.filter(([from, to]) => from !== to);
    if (!moves.length) return;
    if (moves.some(([, to]) => find(to))) throw new Error('That page already exists.');
    const renamed = new Map<string, string>();
    const moved = await mutate((state) => {
      for (const [from, to] of moves) {
        const page = state.pages.find((p) => p.path === from && !p.deleted);
        const target = state.pages.find((p) => p.path === to);
        if (!page || (target && !target.deleted)) throw new Error('Another tab changed this page.');
        // a pending deletion at the target becomes an overwrite of that file
        if (target) Object.assign(target, { content: page.content, dirty: true, deleted: false });
        // sync writes the new file before deleting the old one
        else state.pages.unshift({ path: to, content: page.content, revision: '', dirty: true });
        Object.assign(page, { deleted: true, dirty: true });
      }
      // links to moved pages follow them
      const targets = new Map(moves);
      for (const page of state.pages) {
        if (page.deleted) continue;
        const content = renameLinks(page.content, targets);
        if (content === page.content) continue;
        renamed.set(page.path, page.content);
        Object.assign(page, { content, dirty: true });
      }
    });
    const current = moves.find(([from]) => from === selected.value);
    if (moved && current) select(current[1]);
    // an open page whose links changed shows them, unless it has edits still saving
    else if (moved && renamed.get(selected.value) === draft.value) draft.value = find(selected.value)!.content;
  }

  async function remove(path: string) {
    const removed = await mutate((state) => {
      const page = state.pages.find((p) => p.path === path);
      if (page) Object.assign(page, { deleted: true, dirty: true });
    });
    if (removed && path === selected.value) select(existing(INDEX));
  }

  async function sync() {
    if (screen.value !== 'notebook') return;
    if (syncing.value) {
      again = true;
      return;
    }
    if (!navigator.onLine) {
      status.value = OFFLINE;
      return;
    }
    syncing.value = true;
    status.value = 'Syncing…';
    try {
      // one tab syncs at a time; the others pick up its result through the channel
      const synced = await navigator.locks.request('notitia-sync', { ifAvailable: true }, async (lock) => {
        if (!lock) return false;
        // the network part runs outside the vault lock, so edits keep saving meanwhile
        const state = await withVault((vault) => vault.read());
        if (!state) return true;
        const before = structuredClone(state.pages);
        try {
          const notices = await synchronize(state);
          if (notices.length) notice.value = notices.join(' ');
        } finally {
          await withVault(async (vault) => {
            const current = await vault.read();
            // forgetting this device cleared the vault; do not recreate it
            if (!current) return;
            current.pages = merge(before, state.pages, current.pages);
            await vault.write(current);
            adopt(current.pages);
          });
          channel.postMessage('changed');
        }
        return true;
      });
      needsLogin.value = false;
      status.value = synced ? 'All changes synced' : SAVED;
    } catch (e) {
      if (e instanceof APIError && e.status === 401) {
        needsLogin.value = true;
        status.value = 'Sign in to sync · saved locally';
      } else if (e instanceof TypeError) {
        status.value = OFFLINE;
      } else {
        error.value = message(e);
        status.value = 'Sync paused · saved locally';
      }
    } finally {
      syncing.value = false;
    }
    // edits made during sync are uploaded right away rather than at the next interval
    if (again) {
      again = false;
      await sync();
    }
  }

  async function login(credentials: Login) {
    if (signingIn.value) return false;
    signingIn.value = true;
    error.value = '';
    try {
      await api.login(credentials);
      await withVault(async (vault) => {
        if (!(await vault.read())) await vault.write({ pages: [] });
      });
      screen.value = 'notebook';
      needsLogin.value = false;
      void navigator.storage?.persist();
      await sync();
      return true;
    } catch (e) {
      error.value = message(e);
      return false;
    } finally {
      signingIn.value = false;
    }
  }

  async function forget() {
    if (saving.value || pending.value) {
      error.value = 'Sync your pending changes before forgetting this device.';
      return;
    }
    try {
      await withVault(async (vault) => {
        const state = await vault.read();
        if (state?.pages.some((p) => p.dirty)) throw new Error('Sync pending changes in all tabs first.');
        await api.logout().catch((e) => {
          if (!(e instanceof APIError && e.status === 401)) throw e;
        });
        await vault.clear();
      });
      channel.postMessage('forgotten');
      location.reload();
    } catch (e) {
      error.value = message(e);
    }
  }

  function guardUnload(event: BeforeUnloadEvent) {
    if (saving.value || unsaved) event.preventDefault();
  }

  // listen hears saves from other devices; a dropped stream retries unless the session is gone
  function listen() {
    clearTimeout(retry);
    source?.close();
    source = undefined;
    if (screen.value !== 'notebook' || needsLogin.value) return;
    const next = new EventSource('/api/events');
    source = next;
    next.onmessage = () => {
      void sync();
    };
    next.onerror = () => {
      if (next !== source || next.readyState !== EventSource.CLOSED) return;
      source = undefined;
      retry = setTimeout(listen, 3000);
      void sync();
    };
  }

  watch([screen, needsLogin], listen);

  onMounted(async () => {
    window.addEventListener('online', sync);
    window.addEventListener('popstate', navigate);
    window.addEventListener('beforeunload', guardUnload);
    channel.onmessage = ({ data }) => {
      if (data === 'forgotten') location.reload();
      else
        load().catch((e) => {
          error.value = message(e);
        });
    };
    try {
      await load();
      await sync();
    } catch (e) {
      error.value = message(e);
    }
    if (screen.value === 'loading') screen.value = 'login';
    syncInterval = setInterval(sync, 30_000);
  });

  onUnmounted(() => {
    clearTimeout(syncTimer);
    clearTimeout(retry);
    clearInterval(syncInterval);
    source?.close();
    channel.close();
    window.removeEventListener('online', sync);
    window.removeEventListener('popstate', navigate);
    window.removeEventListener('beforeunload', guardUnload);
  });

  return {
    screen,
    pages: visible,
    selected,
    draft,
    saving,
    pending,
    status,
    syncing,
    error,
    notice,
    needsLogin,
    signingIn,
    open,
    edit,
    create,
    move,
    moveFolder,
    remove,
    sync,
    login,
    forget,
  };
}

function message(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong.';
}
