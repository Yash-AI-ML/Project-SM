import { cacheGet, cacheSet, enqueueOfflineOp, getSyncQueue, removeSyncedOps } from './offlineDb';

const TOKEN_KEY = 'sundaram_auth_tokens';

export function getStoredAuth() {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setStoredAuth(data) {
  if (!data) localStorage.removeItem(TOKEN_KEY);
  else localStorage.setItem(TOKEN_KEY, JSON.stringify(data));
}

let refreshPromise = null;

async function tryRefreshToken() {
  if (refreshPromise) return refreshPromise;
  const stored = getStoredAuth();
  if (!stored?.refreshToken) return null;

  refreshPromise = fetch('/api/auth/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: stored.refreshToken })
  })
    .then(async (res) => {
      if (!res.ok) {
        setStoredAuth(null);
        return null;
      }
      const data = await res.json();
      const updated = { ...stored, accessToken: data.accessToken, refreshToken: data.refreshToken, user: data.user };
      setStoredAuth(updated);
      return updated.accessToken;
    })
    .catch(() => null)
    .finally(() => {
      refreshPromise = null;
    });

  return refreshPromise;
}

export async function apiFetch(url, options = {}, { cacheKey = null } = {}) {
  const stored = getStoredAuth();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (stored?.accessToken) {
    headers.Authorization = `Bearer ${stored.accessToken}`;
  }

  try {
    let res = await fetch(url, { ...options, headers });
    if (res.status === 401 && stored?.refreshToken && !url.includes('/api/auth/')) {
      const newToken = await tryRefreshToken();
      if (newToken) {
        headers.Authorization = `Bearer ${newToken}`;
        res = await fetch(url, { ...options, headers });
      }
    }

    if (!res.ok) {
      const errData = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      throw new Error(errData.error || `Request failed (${res.status})`);
    }

    const json = await res.json();
    if (cacheKey && (!options.method || options.method === 'GET')) {
      await cacheSet(cacheKey, json);
    }
    return json;
  } catch (err) {
    // Offline fallback for cached GETs
    if ((!options.method || options.method === 'GET') && cacheKey) {
      const cached = await cacheGet(cacheKey);
      if (cached !== null) return cached;
    }
    throw err;
  }
}

export async function submitWithOfflineQueue(url, opType, payload) {
  if (!navigator.onLine) {
    const queued = await enqueueOfflineOp(opType, payload);
    return { offlineQueued: true, queued };
  }
  try {
    return await apiFetch(url, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  } catch (err) {
    if (err.message === 'Failed to fetch' || err.name === 'TypeError') {
      const queued = await enqueueOfflineOp(opType, payload);
      return { offlineQueued: true, queued };
    }
    throw err;
  }
}

export async function flushSyncQueue() {
  if (!navigator.onLine) return { synced: 0, remaining: (await getSyncQueue()).length };
  const queue = await getSyncQueue();
  if (!queue.length) return { synced: 0, remaining: 0 };

  const res = await apiFetch('/api/sync', {
    method: 'POST',
    body: JSON.stringify({ operations: queue })
  });
  const succeededIds = (res.results || []).filter((r) => r.ok).map((r) => r.id);
  await removeSyncedOps(succeededIds);
  const remaining = await getSyncQueue();
  return { synced: succeededIds.length, remaining: remaining.length };
}
