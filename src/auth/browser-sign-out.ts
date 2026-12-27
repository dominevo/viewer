/**
 * Signing out of the hub that serves this page (web, planning#1689).
 *
 * That hub's admin UI is on the same origin and keeps a session of its own in
 * this browser: three localStorage keys and the httpOnly cookie. An EXPLICIT
 * sign-out ends it too, whoever it belongs to: a sign-out leaves nobody signed
 * in on that browser. Everything else that ends the viewer's session (the hub
 * refused it, a renewal, a switch of server) leaves it alone and removes only
 * what the viewer seeded (`seeded-session.ts`).
 *
 * The keys go first, before the hub is asked, so a hub that does not answer
 * leaves nothing usable here. Two things can still bring the session back:
 * - an admin page open in a frame or another tab, whose renewal was under way
 *   or whose hub was out of reach: it writes the renewed pair to the same keys.
 *   While this page lives, a pair of a session that was signed out is removed
 *   and ended again;
 * - the cookie, which only the hub can clear. A clear that did not get through
 *   is noted with the ids of the signed-out sessions, and tried again before
 *   the cookie is next used to sign in. The ids outlive this page: a pair of one
 *   of them found then was written back, and is no later sign-in.
 */
import { ADMIN_ACCESS_TOKEN_KEY, ADMIN_REFRESH_TOKEN_KEY, ADMIN_TOKEN_EXPIRES_KEY } from '../device-embed/device-embed-url.js'
import { browserStorage, type SessionStorageLike } from '../device-embed/seeded-session.js'
import { log } from '../lib/logger.js'
import { logoutFromHub, logoutWithin } from './hub-logout.js'
import { CLEAR_HUB_SESSION_WAIT_MS, clearHubSession } from './hub-session-exchange.js'
import { isOtherTokenUser, sessionIdOf } from './session-token.js'

/** The admin UI's last page (`addon-admin-ui/src/lib/last-location.ts`): the next person must not land on it. */
export const ADMIN_LAST_PATH_KEY = 'dominevo:last-path'
/**
 * Set while the hub has not confirmed that the cookie of a signed-out session is
 * cleared: the ids of the signed-out sessions, as a JSON list. Never a token.
 */
export const COOKIE_LEFT_STORAGE_KEY = 'dominevo.v2.hub-cookie-left'

interface AdminSession {
  readonly token: string
  readonly refreshToken: string | null
}

/** Whether `serverUrl` is the hub this page came from. */
export function servesThisPage(serverUrl: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    return new URL(serverUrl).origin === new URL(window.location.origin).origin
  } catch {
    return false
  }
}

/** Remove the admin UI's session from this browser and answer what it was. */
export function takeAdminSession(storage: SessionStorageLike): AdminSession | null {
  const token = storage.getItem(ADMIN_ACCESS_TOKEN_KEY)
  const refreshToken = storage.getItem(ADMIN_REFRESH_TOKEN_KEY)
  for (const key of [ADMIN_ACCESS_TOKEN_KEY, ADMIN_REFRESH_TOKEN_KEY, ADMIN_TOKEN_EXPIRES_KEY, ADMIN_LAST_PATH_KEY]) {
    storage.removeItem(key)
  }
  return token === null || token === '' ? null : { token, refreshToken }
}

/** Storage that is blocked holds no session: `null`, and the sign-out goes on. */
function withStorage<T>(work: (storage: SessionStorageLike) => T): T | null {
  try {
    const storage = browserStorage()
    return storage === null ? null : work(storage)
  } catch {
    return null
  }
}

function endOnHub(origin: string, session: AdminSession): ReturnType<typeof logoutFromHub> {
  return logoutFromHub({ serverUrl: origin, ...session, everywhere: false })
}

/** The sessions signed out while this page lives. A session id is never used again. */
const signedOut = new Set<string>()

function onStorage(event: StorageEvent): void {
  if (event.newValue === null) return
  if (event.key === ADMIN_REFRESH_TOKEN_KEY || event.key === ADMIN_TOKEN_EXPIRES_KEY) {
    // The rest of a pair whose access token was removed below: the three keys arrive one by one.
    withStorage((storage) => (storage.getItem(ADMIN_ACCESS_TOKEN_KEY) === null ? takeAdminSession(storage) : null))
    return
  }
  if (event.key !== ADMIN_ACCESS_TOKEN_KEY) return
  const sessionId = sessionIdOf(event.newValue)
  if (sessionId === null || !signedOut.has(sessionId)) return
  const back = withStorage((storage) => (storage.getItem(ADMIN_ACCESS_TOKEN_KEY) === event.newValue ? takeAdminSession(storage) : null))
  if (back === null) return
  log.warn('server-store', 'A signed-out admin session was written back; removed again')
  const { origin } = window.location
  void endOnHub(origin, back)
  // The page that renewed it set the cookie again as well.
  void clearCookie(origin)
}

function keepSignedOut(sessionIds: readonly string[]): void {
  for (const sessionId of sessionIds) signedOut.add(sessionId)
  // The same listener: adding it again changes nothing.
  window.addEventListener('storage', onStorage)
}

/** The note of a storage that could not take it (blocked, or full): kept for the life of the page. */
let unsavedNote: readonly string[] | null = null

/** A note that cannot be read still says that a cookie was left; it only names no session. */
function parseNote(raw: string): readonly string[] {
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** The signed-out sessions whose cookie the hub has not cleared; `null` when no cookie was left. */
function readCookieLeft(): readonly string[] | null {
  const raw = withStorage((storage) => storage.getItem(COOKIE_LEFT_STORAGE_KEY))
  if (raw === null) return unsavedNote
  return [...parseNote(raw), ...(unsavedNote ?? [])]
}

function noteCookieLeft(): void {
  const sessionIds = [...new Set([...(readCookieLeft() ?? []), ...signedOut])]
  const saved = withStorage((storage) => {
    storage.setItem(COOKIE_LEFT_STORAGE_KEY, JSON.stringify(sessionIds))
    return true
  })
  unsavedNote = saved === true ? null : sessionIds
}

function forgetCookieLeft(): void {
  unsavedNote = null
  withStorage((storage) => storage.removeItem(COOKIE_LEFT_STORAGE_KEY))
}

/** Whether the hub cleared the cookie. */
async function clearCookie(origin: string): Promise<boolean> {
  // Noted first: the page may be closed during the wait.
  noteCookieLeft()
  const cleared = await clearHubSession(origin)
  if (cleared) forgetCookieLeft()
  else log.warn('server-store', 'The hub did not clear the session cookie; tried again before it is next used')
  return cleared
}

/** End the browser's own session with the hub that serves this page. Never throws, and takes at most `waitMs`. */
export async function signOutBrowser(leavingToken: string | null, waitMs: number): Promise<void> {
  const { origin } = window.location
  const admin = withStorage(takeAdminSession)
  const sessionIds = [admin?.token, leavingToken].map((token) => (typeof token === 'string' ? sessionIdOf(token) : null))
  keepSignedOut(sessionIds.filter((id) => id !== null))
  await Promise.all([clearCookie(origin), admin === null ? null : endAdminSession(origin, admin, leavingToken, waitMs)])
}

async function endAdminSession(origin: string, admin: AdminSession, leavingToken: string | null, waitMs: number): Promise<void> {
  const outcome = await logoutWithin(endOnHub(origin, admin), waitMs)
  if (outcome === 'done') return
  // The names in the tokens are only compared for this line; they decide nothing.
  log.warn('server-store', 'The admin session was removed here but not ended on the hub', {
    outcome,
    anotherPerson: isOtherTokenUser(leavingToken, admin.token),
  })
}

/**
 * Whether the hub's cookie may be used to sign in. Not while a sign-out could
 * not clear it: that is tried again first. An admin session in the storage was
 * signed in after that sign-out, and the cookie is that session's, unless it is
 * one of those signed out: an admin page left open wrote it back after the
 * viewer's was gone. That one is removed and ended here.
 */
export async function hubCookieUsable(origin: string): Promise<boolean> {
  const left = readCookieLeft()
  if (left === null) return true
  // Listened for from here on too: the admin page may still be open.
  keepSignedOut(left)
  const token = withStorage((storage) => storage.getItem(ADMIN_ACCESS_TOKEN_KEY))
  if (token === null) return clearCookie(origin)
  const sessionId = sessionIdOf(token)
  if (sessionId === null || !signedOut.has(sessionId)) {
    forgetCookieLeft()
    return true
  }
  log.warn('server-store', 'A signed-out admin session was found written back; removed again')
  const back = withStorage(takeAdminSession)
  // Both are waited for: the page may leave for the hub's login right after, which would cut them short.
  const [cleared] = await Promise.all([
    clearCookie(origin),
    back === null ? null : endAdminSession(origin, back, null, CLEAR_HUB_SESSION_WAIT_MS),
  ])
  return cleared
}
