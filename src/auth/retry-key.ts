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

/** The one place that decides whether a hub is sent the key. Every one is: a hub that does not know it ignores it. */
export function sendsRetryKey(_serverId: string): boolean {
  return true
}

const KEY_BYTES = 32
/** 32 bytes in base64url. */
const KEY_SHAPE = /^[A-Za-z0-9_-]{43}$/

/** The key in this slot, when it was made for this token. */
function heldKey(slot: string | null, refreshToken: string): string | null {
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

export type RetryKey =
  | { readonly kind: 'key'; readonly key: string }
  /** It could not be made or stored: the refresh goes without. A key that a restart would forget proves nothing. */
  | { readonly kind: 'none' }
  /** There may be one already, and another one would make this phone look like the thief: do not refresh now. */
  | { readonly kind: 'unreadable' }

export interface RetryKeys {
  /** The key to send with `refreshToken`: the one already made for it, else a new one that is stored first. */
  keyFor(serverId: string, refreshToken: string, unwanted: () => boolean): Promise<RetryKey>
  /** Only once the new token is stored. One that stays behind is bound to a dead token, and replaced by the next. */
  drop(serverId: string): Promise<void>
  /** The session ends here: the slot goes with it, this drops what is in memory. */
  forget(serverId: string): void
}

const NONE: RetryKey = { kind: 'none' }

export function createRetryKeys(vault: RetryKeyVault): RetryKeys {
  /** Stored ones, for a keychain that cannot be read for a moment. */
  const inMemory = new Map<string, { readonly refreshToken: string; readonly key: string }>()
  const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

  return {
    async keyFor(serverId, refreshToken, unwanted) {
      const known = inMemory.get(serverId)
      if (known !== undefined && known.refreshToken === refreshToken) return { kind: 'key', key: known.key }
      let slot: string | null
      try {
        slot = await vault.getRetryKey(serverId)
      } catch (err) {
        log.warn('session', 'The retry key cannot be read: the renewal waits', { message: messageOf(err) })
        return { kind: 'unreadable' }
      }
      if (unwanted()) return NONE
      let key = heldKey(slot, refreshToken)
      if (key === null) {
        try {
          key = bytesToBase64Url(expoPkcePrimitives.randomBytes(KEY_BYTES))
          await vault.setRetryKey(serverId, JSON.stringify({ for: refreshToken, key }))
        } catch (err) {
          log.warn('session', 'No retry key for this renewal', { message: messageOf(err) })
          return NONE
        }
      }
      if (!unwanted()) inMemory.set(serverId, { refreshToken, key })
      return { kind: 'key', key }
    },
    async drop(serverId) {
      inMemory.delete(serverId)
      try {
        await vault.clearRetryKey(serverId)
      } catch (err) {
        log.warn('session', 'A used retry key could not be deleted', { message: messageOf(err) })
      }
    },
    forget: (serverId) => void inMemory.delete(serverId),
  }
}
