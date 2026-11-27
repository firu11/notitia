import { computed, onMounted, onUnmounted, ref } from 'vue'
import type { Login } from '../api/types'
import { APIError, request } from '../lib/http'
import { synchronize } from '../lib/sync'
import { withVault, type LocalPage, type Workspace } from '../lib/vault'

export function useWorkspace() {
  const pages = ref<LocalPage[]>([])
  const ready = ref(false)
  const loading = ref(true)
  const loginPending = ref(false)
  const needsLogin = ref(false)
  const error = ref('')
  const notice = ref('')
  const status = ref('Saved on this device')
  const selected = ref('')
  const draft = ref('')
  const baseRevision = ref('')
  const saving = ref(0)
  const visible = computed(() => pages.value.filter(p => !p.deleted).sort((a, b) => a.path.localeCompare(b.path)))
  const pending = computed(() => pages.value.filter(p => p.dirty).length)
  let syncing = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let interval: ReturnType<typeof setInterval> | undefined
  const channel = new BroadcastChannel('notes-workspace')

  function adopt(state: Workspace) {
    pages.value = state.pages
    const current = state.pages.find(p => p.path === selected.value && !p.deleted)
    if (!current && saving.value === 0) {
      select(state.pages.find(p => !p.deleted)?.path ?? '')
    } else if (current && saving.value === 0 && current.content === draft.value) {
      baseRevision.value = current.revision
    }
  }

  async function refresh() {
    await withVault(async vault => {
      const state = await vault.read()
      if (!state) return
      const old = pages.value.find(p => p.path === selected.value)
      const next = state.pages.find(p => p.path === selected.value)
      const pristine = saving.value === 0 && old?.content === draft.value
      adopt(state)
      if (pristine && next && !next.deleted) {
        draft.value = next.content
        baseRevision.value = next.revision
      }
      ready.value = true
    })
  }

  function select(path: string) {
    const page = pages.value.find(p => p.path === path)
    selected.value = path
    draft.value = page?.content ?? ''
    baseRevision.value = page?.revision ?? ''
  }

  async function mutate(change: (state: Workspace) => void) {
    saving.value++
    try {
      await withVault(async vault => {
        const state = await vault.read() ?? { pages: [] }
        change(state)
        await vault.write(state)
        pages.value = state.pages
      })
      channel.postMessage('changed')
      status.value = 'Saved on this device'
      clearTimeout(timer)
      timer = setTimeout(() => { void sync() }, 700)
      return true
    } catch (e) {
      error.value = `Not saved: ${message(e)}. Keep this tab open and copy your text somewhere safe.`
      return false
    } finally { saving.value-- }
  }

  async function edit(content: string) {
    const previous = draft.value
    draft.value = content
    const path = selected.value
    const revision = baseRevision.value
    await mutate(state => {
      const page = state.pages.find(p => p.path === path)
      if (page?.dirty && !page.deleted && page.content !== previous && page.content !== content) {
        state.pages.push({
          path: `${path.slice(0, -3)} (conflict ${crypto.randomUUID()}).md`,
          content: page.content, revision: '', dirty: true,
        })
        notice.value = 'Another tab edited this page. Both versions have been kept.'
      }
      if (page) Object.assign(page, { content, revision: page.content === previous ? page.revision : revision, dirty: true, deleted: false })
      else state.pages.push({ path, content, revision, dirty: true })
    })
  }

  async function create() {
    let path = 'new-note.md'
    const created = await mutate(state => {
      for (let n = 2; state.pages.some(p => p.path === path); n++) path = `new-note-${n}.md`
      state.pages.push({ path, content: '', revision: '', dirty: true })
    })
    if (created) select(path)
    return created
  }

  async function move(path: string) {
    path = normalize(path)
    if (path === selected.value) return
    const old = selected.value
    const moved = await mutate(state => {
      if (state.pages.some(p => p.path === path)) throw new Error('That page already exists.')
      const page = state.pages.find(p => p.path === old)
      if (!page) throw new Error('This page no longer exists.')
      // write the new file before deleting the old one during sync
      state.pages.unshift({ path, content: page.content, revision: '', dirty: true })
      page.deleted = true
      page.dirty = true
    })
    if (moved) select(path)
  }

  async function remove() {
    const path = selected.value
    const removed = await mutate(state => {
      const page = state.pages.find(p => p.path === path)
      if (page) Object.assign(page, { deleted: true, dirty: true })
    })
    if (removed) select(visible.value[0]?.path ?? '')
  }

  async function sync() {
    if (syncing || !ready.value) return
    if (!navigator.onLine) {
      status.value = 'Offline · saved on this device'
      return
    }
    syncing = true
    status.value = 'Syncing…'
    try {
      await withVault(async vault => {
        const state = await vault.read()
        if (!state) return
        const old = pages.value.find(p => p.path === selected.value)
        const pristine = saving.value === 0 && old?.content === draft.value
        try {
          const messages = await synchronize(state)
          if (messages.length) notice.value = messages.join(' ')
        } finally {
          await vault.write(state)
          adopt(state)
          const current = state.pages.find(p => p.path === selected.value)
          if (pristine && saving.value === 0 && current) {
            draft.value = current.content
            baseRevision.value = current.revision
          }
          channel.postMessage('changed')
        }
      })
      needsLogin.value = false
      status.value = 'All changes synced'
    } catch (e) {
      if (e instanceof APIError && e.status === 401) {
        needsLogin.value = true
        status.value = 'Sign in to sync · saved locally'
      } else if (e instanceof TypeError) {
        status.value = 'Offline · saved on this device'
      } else {
        error.value = message(e)
        status.value = 'Sync paused · saved locally'
      }
    } finally { syncing = false }
  }

  async function login(credentials: Login) {
    if (loginPending.value) return
    loginPending.value = true
    error.value = ''
    try {
      await request('login', { method: 'POST', body: JSON.stringify(credentials) })
      await withVault(async vault => {
        if (!await vault.read()) await vault.write({ pages: [] })
      })
      ready.value = true
      needsLogin.value = false
      void navigator.storage?.persist()
      await sync()
    } catch (e) { error.value = message(e) }
    finally { loginPending.value = false }
  }

  async function forget() {
    if (saving.value || pending.value) {
      error.value = 'Sync your pending changes before forgetting this device.'
      return
    }
    try {
      await withVault(async vault => {
        const state = await vault.read()
        if (state?.pages.some(p => p.dirty)) throw new Error('Sync pending changes in all tabs first.')
        await request('logout', { method: 'POST' }).catch(e => {
          if (!(e instanceof APIError && e.status === 401)) throw e
        })
        await vault.clear()
      })
      channel.postMessage('forgotten')
      location.reload()
    } catch (e) { error.value = message(e) }
  }

  function unload(event: BeforeUnloadEvent) {
    if (saving.value || error.value.startsWith('Not saved:')) event.preventDefault()
  }
  function online() { void sync() }
  onMounted(async () => {
    window.addEventListener('online', online)
    window.addEventListener('beforeunload', unload)
    channel.onmessage = event => {
      if (event.data === 'forgotten') location.reload()
      else void refresh().catch(e => { error.value = message(e) })
    }
    try {
      await refresh()
      if (ready.value) await sync()
    } catch (e) { error.value = message(e) }
    finally { loading.value = false }
    interval = setInterval(() => { void sync() }, 30_000)
  })
  onUnmounted(() => {
    clearTimeout(timer)
    clearInterval(interval)
    channel.close()
    window.removeEventListener('online', online)
    window.removeEventListener('beforeunload', unload)
  })
  return { pages: visible, ready, loading, loginPending, needsLogin, error, notice, status, selected, draft, pending, saving, select, edit, create, move, remove, sync, login, forget }
}

function message(e: unknown) { return e instanceof Error ? e.message : 'Something went wrong.' }

function normalize(path: string) {
  path = path.trim()
  if (!path.endsWith('.md')) path += '.md'
  if (path === '.md' || path.length > 512 || /[\\\0\r\n]/.test(path) || path.split('/').some(p => !p || p.startsWith('.') || p.trim() !== p)) {
    throw new Error('Use a relative path such as Projects/Idea.md, without hidden or parent directories.')
  }
  return path
}
