import { APIError, api } from './http';
import { conflictCopy } from './pages';
import type { Workspace } from './vault';

// synchronize uploads dirty pages, then replaces state with the server's pages,
// downloading only those whose revision changed.
// It mutates state as it goes so the caller can persist progress after a failure.
// It returns notices about conflicts it resolved by keeping both versions.
export async function synchronize(state: Workspace): Promise<string[]> {
  const server = new Map((await api.list()).map((page) => [page.path, page.revision]));
  const notices: string[] = [];
  for (const page of [...state.pages]) {
    if (!page.dirty) continue;
    const revision = server.get(page.path);

    if (page.deleted) {
      if (revision === page.revision) await api.remove(page);
      else if (revision !== undefined) notices.push(`“${page.path}” changed elsewhere. Its deletion was cancelled.`);
      continue;
    }

    if ((revision ?? '') !== page.revision) {
      // the same text on both sides is not a conflict
      if (revision !== undefined && (await api.read(page.path)).content === page.content) continue;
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

  const local = new Map(state.pages.map((page) => [page.path, page]));
  state.pages = await Promise.all(
    (await api.list()).map(({ path, revision }) => {
      const page = local.get(path);
      return page && !page.dirty && page.revision === revision ? page : api.read(path);
    }),
  );
  return notices;
}
