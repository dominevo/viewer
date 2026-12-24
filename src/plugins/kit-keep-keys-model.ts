/**
 * kit-keep-keys-model — which keys an app may keep from the desktop window's menu, and the one list
 * the shell holds for the whole page (host API 28, planning#1522).
 *
 * The shell's `holdKeys` (bridge API 4) REPLACES its list on every call and knows nothing of callers,
 * so the page keeps the claims and declares their union: a caller that leaves takes only its own keys
 * with it. The shell drops the hold by itself when the window loses the keyboard, navigates, reloads
 * or crashes, and accepts nothing on macOS or while the window does not have the keyboard; its last
 * answer is the only thing reported as held, and it can be out of date while the keyboard is in a frame.
 *
 * No React and no `window` here: the hook (`kit-keep-keys.ts`) wires both.
 */
import { DESKTOP_HOLDABLE_KEYS, type DesktopHoldableKey, type DesktopViewerBridge } from '@dominevo/types/client'

/** The key that quits the application where the menu has one. It stays with the shell. */
type QuitKey = 'ctrl+q'

/** A key an app may keep: Ctrl plus one letter, no other modifier. */
export type KitKeepableKey = Exclude<DesktopHoldableKey, QuitKey>

function isOffered(key: DesktopHoldableKey): key is KitKeepableKey {
  return key !== 'ctrl+q'
}

/**
 * Every key the kit offers, sorted: the shell's own list without the quit key. Nothing with Shift,
 * Alt, Cmd or a function key is on the shell's list, so the window can always be reloaded, closed and
 * left from the keyboard whatever an app keeps.
 */
export const KIT_KEEPABLE_KEYS: readonly KitKeepableKey[] = DESKTOP_HOLDABLE_KEYS.filter(isOffered).sort()

/** The first bridge API that carries `holdKeys`. */
export const KEEP_KEYS_BRIDGE_API = 4

/** What a bundle handed over, narrowed: the offered keys in it, each once, sorted. Anything else is dropped. */
export function keepableKeys(raw: unknown): readonly KitKeepableKey[] {
  if (!Array.isArray(raw)) return []
  return KIT_KEEPABLE_KEYS.filter((key) => raw.includes(key))
}

/** Hands the shell the page's list. The answer is still unread. */
export type KeyHolder = (keys: readonly KitKeepableKey[]) => Promise<unknown>

/** The shell's key hold, or null: no shell, a shell below bridge API 4, or one without the method. */
export function keyHolder(bridge: DesktopViewerBridge | null): KeyHolder | null {
  if (bridge === null) return null
  const api: unknown = bridge.bridgeApi
  if (typeof api !== 'number' || api < KEEP_KEYS_BRIDGE_API) return null
  if (typeof bridge.holdKeys !== 'function') return null
  return (keys) => bridge.holdKeys(keys)
}

export interface KeepKeysRegistry {
  /** The shell can keep keys at all. */
  readonly supported: boolean
  /** Keep these keys until the returned function is called. */
  readonly claim: (keys: readonly KitKeepableKey[]) => () => void
  /** The keys the shell said it holds, as of its last answer. The same array until it changes. */
  readonly held: () => readonly KitKeepableKey[]
  readonly subscribe: (listener: () => void) => () => void
  /** The window lost the keyboard: the shell dropped the hold by itself. */
  readonly dropped: () => void
  /** The window has the keyboard again: declare what is still claimed. */
  readonly redeclare: () => void
}

const NONE: readonly KitKeepableKey[] = []

function sameKeys(a: readonly KitKeepableKey[], b: readonly KitKeepableKey[]): boolean {
  return a.length === b.length && a.every((key, index) => key === b[index])
}

/** The page's claims over one shell. With no shell (`hold` null) every call is a no-op. */
export function createKeepKeysRegistry(hold: KeyHolder | null): KeepKeysRegistry {
  const claims = new Set<{ readonly keys: readonly KitKeepableKey[] }>()
  const listeners = new Set<() => void>()
  /** The list the shell was last handed and still has, as far as the page knows. */
  let declared: readonly KitKeepableKey[] = NONE
  let accepted: readonly KitKeepableKey[] = NONE
  /** Rises with every call: an answer to an older call is dropped. */
  let latest = 0

  const setAccepted = (next: readonly KitKeepableKey[]): void => {
    if (sameKeys(accepted, next)) return
    accepted = next.length === 0 ? NONE : next
    for (const listener of listeners) listener()
  }

  const union = (): readonly KitKeepableKey[] =>
    KIT_KEEPABLE_KEYS.filter((key) => [...claims].some((claim) => claim.keys.includes(key)))

  const declare = (force: boolean): void => {
    if (hold === null) return
    const wanted = union()
    if (!force && sameKeys(wanted, declared)) return
    declared = wanted
    latest += 1
    const mine = latest
    // A key that is no longer wanted is not held from this moment, whatever the shell answers.
    setAccepted(accepted.filter((key) => wanted.includes(key)))
    const read = (answer: unknown): void => {
      if (mine === latest) setAccepted(keepableKeys(answer).filter((key) => wanted.includes(key)))
    }
    try {
      hold(wanted).then(read, () => read(NONE))
    } catch {
      read(NONE)
    }
  }

  return {
    supported: hold !== null,
    claim: (keys) => {
      const entry = { keys }
      claims.add(entry)
      declare(false)
      return () => {
        if (claims.delete(entry)) declare(false)
      }
    },
    held: () => accepted,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dropped: () => {
      latest += 1
      declared = NONE
      setAccepted(NONE)
    },
    redeclare: () => {
      if (claims.size > 0) declare(true)
    },
  }
}
