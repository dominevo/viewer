/**
 * The retry key of a session refresh (planning#1317).
 *
 * The hub takes a rotated-out refresh token that comes back for a stolen one and ends the session. A phone whose answer
 * was lost, or whose app was killed before it stored the new token, does just that. So it makes a random key before the
 * first try and sends the same one with every try for the same token: only the phone that began can show it.
 *
 * It lives next to the refresh token, in the same secure store and as readable (`ServerStore`), bound to the token it
 * was made for. Never log it.
 */
import { bytesToBase64Url } from '../device-cert/base64url.js'
import { expoPkcePrimitives } from '../device-cert/pkce-expo.js'
import { log } from '../lib/logger.js'

/** One slot per server. */
export interface RetryKeyVault {
  getRetryKey(serverId: string): Promise<string | null>
  setRetryKey(serverId: string, value: string): Promise<void>
  clearRetryKey(serverId: string): Promise<void>
}

/** The one place that decides whether a hub is sent the key. One that does not know the field drops it unread. */
export function sendsRetryKey(_serverId: string): boolean {
  return true
}

const KEY_BYTES = 32
/** 32 bytes in base64url. */
const KEY_SHAPE = /^[A-Za-z0-9_-]{43}$/

/** The key in this slot, when it was made for this token. */
function keyFor(slot: string | null, refreshToken: string): string | null {
  if (slot === null) return null
  try {
    const held: unknown = JSON.parse(slot)
    if (typeof held !== 'object' || held === null || Reflect.get(held, 'for') !== refreshToken) return null
    const key: unknown = Reflect.get(held, 'key')
    return typeof key === 'string' && KEY_SHAPE.test(key) ? key : null
  } catch {
    return null
  }
}

/**
 * The key to send with `refreshToken`: the one already made for it, else a new one that is stored first. `null` = it
 * could not be made or stored, and the refresh goes without: a key that a restart would forget proves nothing.
 */
export async function retryKeyFor(vault: RetryKeyVault, serverId: string, refreshToken: string, unwanted: () => boolean): Promise<string | null> {
  try {
    const held = keyFor(await vault.getRetryKey(serverId), refreshToken)
    if (held !== null || unwanted()) return held
    const key = bytesToBase64Url(expoPkcePrimitives.randomBytes(KEY_BYTES))
    await vault.setRetryKey(serverId, JSON.stringify({ for: refreshToken, key }))
    return key
  } catch (err) {
    log.warn('session', 'No retry key for this renewal', { message: err instanceof Error ? err.message : String(err) })
    return null
  }
}

/** Only once the new token is stored. One that stays behind is bound to a dead token, and replaced by the next. */
export async function dropRetryKey(vault: RetryKeyVault, serverId: string): Promise<void> {
  try {
    await vault.clearRetryKey(serverId)
  } catch (err) {
    log.warn('session', 'A used retry key could not be deleted', { message: err instanceof Error ? err.message : String(err) })
  }
}
