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
  /** How often the slot could not be read ({@link Misses}); no secret, and kept where a keychain that fails does not matter. */
  getRetryKeyMisses(serverId: string): Promise<string | null>
  setRetryKeyMisses(serverId: string, value: string | null): Promise<void>
}

/** The one place that decides whether a hub is sent the key. Every one is: a hub that does not know it ignores it. */
export function sendsRetryKey(_serverId: string): boolean {
  return true
}

/**
 * A slot that never becomes readable must not end all renewals. After this many failed reads, each at least this long
 * after the one before, the token is sent without a key, as an app without retry keys sends it.
 */
const MISS_LIMIT = 5
const MISS_APART_MS = 50_000

/** Failed reads in a row. On the disk: an app that is killed between two tries would never reach the limit. */
interface Misses {
  readonly count: number
  /** When the last one was counted. */
  readonly at: number
}

function parseMisses(raw: string | null): Misses | null {
  if (raw === null) return null
  try {
    const held: unknown = JSON.parse(raw)
    if (typeof held !== 'object' || held === null) return null
    const count: unknown = Reflect.get(held, 'count')
    const at: unknown = Reflect.get(held, 'at')
    return typeof count === 'number' && typeof at === 'number' ? { count, at } : null
  } catch {
    return null
  }
}

const KEY_BYTES = 32
/** 32 bytes in base64url. */
const KEY_SHAPE = /^[A-Za-z0-9_-]{43}$/

/** Throws where the app build has no random source. */
function newKey(): string {
  return bytesToBase64Url(expoPkcePrimitives.randomBytes(KEY_BYTES))
}

/** For the one refresh of a session that is stored nowhere: it is never repeated, so its key is not kept either. */
export function retryKeyOfOneTry(): string | null {
  try {
    return newKey()
  } catch {
    return null
  }
}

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
  /** There may be one already, and going without it could end the session: do not refresh now. Bounded by {@link MISS_LIMIT}. */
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
  /** The failed reads of each slot, for a disk that does not take them either. */
  const misses = new Map<string, Misses>()
  const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

  const storeMisses = async (serverId: string, value: Misses | null): Promise<void> => {
    try {
      await vault.setRetryKeyMisses(serverId, value === null ? null : JSON.stringify(value))
    } catch (err) {
      log.warn('session', 'The failed reads of the retry key could not be noted', { message: messageOf(err) })
    }
  }

  /** One more failed read: whether the renewal waits for the key, or goes without. */
  const missed = async (serverId: string, reason: string, unwanted: () => boolean): Promise<RetryKey> => {
    const onDisk = await vault.getRetryKeyMisses(serverId).then(parseMisses, () => null)
    if (unwanted()) return NONE
    const before = misses.get(serverId) ?? onDisk
    const now = Date.now()
    // Either way: a clock that was set back must not stop the count.
    const counts = before === null || Math.abs(now - before.at) >= MISS_APART_MS
    const held: Misses = counts ? { count: (before?.count ?? 0) + 1, at: now } : before
    misses.set(serverId, held)
    if (counts) await storeMisses(serverId, held)
    if (held.count < MISS_LIMIT) {
      log.warn('session', 'The retry key cannot be read: the renewal waits', { message: reason, failedReads: held.count })
      return { kind: 'unreadable' }
    }
    log.warn('session', 'The retry key can still not be read: the renewal goes without it', { message: reason, failedReads: held.count })
    return NONE
  }

  return {
    async keyFor(serverId, refreshToken, unwanted) {
      const known = inMemory.get(serverId)
      if (known !== undefined && known.refreshToken === refreshToken) return { kind: 'key', key: known.key }
      let slot: string | null
      try {
        slot = await vault.getRetryKey(serverId)
      } catch (err) {
        return missed(serverId, messageOf(err), unwanted)
      }
      misses.delete(serverId)
      await storeMisses(serverId, null)
      if (unwanted()) return NONE
      let key = heldKey(slot, refreshToken)
      if (key === null) {
        try {
          key = newKey()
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
    forget: (serverId) => {
      inMemory.delete(serverId)
      misses.delete(serverId)
    },
  }
}
