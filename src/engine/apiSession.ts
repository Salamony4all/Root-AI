/**
 * Client-side session capability helper for authenticated same-origin /api requests.
 * No-ops gracefully in headless unit-test environments without `window`.
 */

let cachedSessionToken: string | null = null;
let inflightSessionPromise: Promise<string | null> | null = null;

export async function getMizanSessionToken(forceRefresh = false): Promise<string | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return null;
  }
  if (!forceRefresh && cachedSessionToken) {
    return cachedSessionToken;
  }
  if (!forceRefresh && inflightSessionPromise) {
    return inflightSessionPromise;
  }

  inflightSessionPromise = (async () => {
    try {
      const res = await fetch('/api/session', {
        method: 'GET',
        credentials: 'same-origin',
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { ok?: boolean; token?: string };
      if (body.ok && typeof body.token === 'string' && body.token.length > 0) {
        cachedSessionToken = body.token;
        return body.token;
      }
      return null;
    } catch {
      return null;
    } finally {
      inflightSessionPromise = null;
    }
  })();

  return inflightSessionPromise;
}

export async function mizanApiFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const token = await getMizanSessionToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('X-Mizan-Token', token);
  }
  const first = await fetch(input, {
    ...init,
    credentials: 'same-origin',
    headers,
  });
  if (first.status === 401 && typeof window !== 'undefined') {
    const refreshed = await getMizanSessionToken(true);
    if (refreshed) {
      headers.set('X-Mizan-Token', refreshed);
      return fetch(input, {
        ...init,
        credentials: 'same-origin',
        headers,
      });
    }
  }
  return first;
}
