/**
 * Token storage. The access token lives in memory only (an XSS-readable
 * localStorage copy would outlive the 10-minute window for no benefit); the
 * refresh token is persisted so a page reload keeps the session.
 */
const REFRESH_TOKEN_KEY = "manifold:refresh-token"
const AUTH_LOCK_NAME = "manifold:auth-refresh"

let accessToken: string | null = null
let accessTokenExpiresAtMs: number | null = null
const sessionListeners = new Set<() => void>()

function notifySession() {
  for (const listener of sessionListeners) {
    listener()
  }
}

export function setAccessToken(token: string | null) {
  accessToken = token
}

export function getAccessToken() {
  return accessToken
}

export function setAccessTokenExpiresAt(expiresAtMs: number | null) {
  accessTokenExpiresAtMs = expiresAtMs
}

export function getAccessTokenExpiresAtMs() {
  return accessTokenExpiresAtMs
}

export function setRefreshToken(token: string) {
  const previous = getRefreshToken()

  try {
    localStorage.setItem(REFRESH_TOKEN_KEY, token)
  } catch {
    // Private mode or a full quota: the session then ends with the page.
  }

  if (previous !== token) {
    notifySession()
  }
}

export function getRefreshToken() {
  try {
    return localStorage.getItem(REFRESH_TOKEN_KEY)
  } catch {
    return null
  }
}

export function clearSession() {
  accessToken = null
  accessTokenExpiresAtMs = null
  try {
    localStorage.removeItem(REFRESH_TOKEN_KEY)
  } catch {
    // Nothing to do: the in-memory token is already gone.
  }
  notifySession()
}

export function subscribeSession(listener: () => void) {
  sessionListeners.add(listener)
  return () => {
    sessionListeners.delete(listener)
  }
}

export async function withAuthLock<T>(run: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined

  if (!locks) {
    return run()
  }

  return locks.request(AUTH_LOCK_NAME, { mode: "exclusive" }, run)
}

function handleStorage(event: StorageEvent) {
  if (event.key !== REFRESH_TOKEN_KEY) {
    return
  }

  if (event.newValue === null) {
    // Another tab signed out: drop this tab's in-memory tokens too.
    clearSession()
    return
  }

  if (event.newValue !== event.oldValue) {
    // Another tab rotated the refresh token. Drop the stale in-memory access
    // token so the next request goes through the controlled refresh path.
    accessToken = null
    accessTokenExpiresAtMs = null
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", handleStorage)
}
