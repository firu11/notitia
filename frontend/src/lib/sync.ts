import { APIError, api } from './http';
import { conflictCopy } from './pages';
import type { Workspace } from './vault';

// synchronize uploads dirty pages, then replaces state with the server's pages.
// It mutates state as it goes so the caller can persist progress after a failure.
// It returns notices about conflicts it resolved by keeping both versions.
export async function synchronize(state: Workspace): Promise<string[]> {
  const server = new Map((await api.list()).map((page) => [page.path, page]));
  const notices: string[] = [];
  for (const page of [...state.pages]) {
    if (!page.dirty) continue;
    const remote = server.get(page.path);

    if (page.deleted) {
      if (remote?.revision === page.revision) await api.remove(page);
      else if (remote) notices.push(`“${page.path}” changed elsewhere. Its deletion was cancelled.`);
      continue;
    }
    if (remote?.content === page.content) continue;

    if ((remote?.revision ?? '') !== page.revision) {
      const copy = conflictCopy(page);
      state.pages.push(copy);
      page.dirty = false;
      notices.push(`Both versions kept: your edits to “${page.path}” are in a conflict copy.`);
      Object.assign(copy, await api.save(copy), { dirty: false });
      continue;
    }

    try {
      Object.assign(page, await api.save(page), { dirty: false });
    } catch (error) {
      if (error instanceof APIError && error.status === 409) {
        throw new Error('A page changed during sync. Your edits are safe locally; sync again to keep both versions.');
      }
      throw error;
    }
  }
  state.pages = await api.list();
  return notices;
}
