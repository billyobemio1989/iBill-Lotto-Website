import { auth } from './firebase.ts';

async function performFetch(
  path: string,
  options: RequestInit,
  forceRefreshToken: boolean
): Promise<Response> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const currentUser = auth.currentUser;
  if (currentUser) {
    const token = await currentUser.getIdToken(forceRefreshToken);
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(path, { ...options, headers });
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { requireAuth?: boolean } = {}
): Promise<T> {
  const { requireAuth: mustAuth, ...fetchOptions } = options;
  const currentUser = auth.currentUser;
  if (!currentUser && mustAuth) {
    throw new Error('Please sign in with Google first.');
  }

  let res = await performFetch(path, fetchOptions, false);

  // Retry once with a force-refreshed ID token on 401/403 so stale cached tokens cannot block verified admins
  if (currentUser && (res.status === 401 || res.status === 403)) {
    res = await performFetch(path, fetchOptions, true);
  }

  const text = await res.text();
  let json: unknown = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { error: text || `HTTP ${res.status}` };
  }

  if (!res.ok) {
    const errObj = json as { error?: string; lock?: unknown };
    const err = new Error(errObj.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      payload?: unknown;
    };
    err.status = res.status;
    err.payload = json;
    throw err;
  }

  return json as T;
}
