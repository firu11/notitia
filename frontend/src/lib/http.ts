import type { Login, Page, PageInfo } from '../api/types';

export class APIError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    ...init,
    signal: AbortSignal.timeout(10_000),
    headers: { 'Content-Type': 'application/json' },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({ message: `Request failed (${response.status})` }));
    throw new APIError(response.status, body.message);
  }
  return response.json();
}

export const api = {
  login: (credentials: Login) => request('login', { method: 'POST', body: JSON.stringify(credentials) }),
  logout: () => request('logout', { method: 'POST' }),
  shared: (path: string, id: string) => request<Page>(`share?${new URLSearchParams({ path, id })}`),
  list: () => request<PageInfo[]>('pages'),
  read: (path: string) => request<Page>(`pages?${new URLSearchParams({ path })}`),
  save: ({ path, content, revision }: Page) => request<Page>('pages', { method: 'PUT', body: JSON.stringify({ path, content, revision }) }),
  remove: ({ path, revision }: Page) => request(`pages?${new URLSearchParams({ path, revision })}`, { method: 'DELETE' }),
};
