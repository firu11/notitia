export class APIError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    signal: AbortSignal.timeout(10_000),
    ...init,
    headers: { 'Content-Type': 'application/json', ...init.headers },
    credentials: 'same-origin',
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({ message: `Request failed (${response.status})` }))
    throw new APIError(response.status, body.message)
  }
  return response.json() as Promise<T>
}
