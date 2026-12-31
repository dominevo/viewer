/**
 * The sign-outs a person makes (planning#1756). A certificate try for a saved server runs on its own, and a sign-out
 * that is under way, or was made while the try ran, wins over it: the session is not opened again.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'

const done = new Map<string, number>()
const running = new Map<string, number>()
const countOf = (of: Map<string, number>, serverId: string): number => of.get(serverId) ?? 0

/** The person is signing out of `serverId`; call what it answers when that has ended. `stayed`: it did not come through. */
export function beginSignOut(serverId: string): (stayed?: boolean) => void {
  running.set(serverId, countOf(running, serverId) + 1)
  let ended = false
  return (stayed = false) => {
    if (ended) return
    ended = true
    running.set(serverId, countOf(running, serverId) - 1)
    if (!stayed) done.set(serverId, countOf(done, serverId) + 1)
  }
}

/** Answers, from here on, whether a sign-out of `serverId` is under way or has signed the person out. */
export function signOutSince(serverId: string): () => boolean {
  const before = countOf(done, serverId)
  return () => countOf(running, serverId) > 0 || countOf(done, serverId) !== before
}

/**
 * The same sign-outs as the phone holds them, for an app killed before one ends: written before the hub is asked
 * anything, and read at the next start.
 */
const LEAVING_STORAGE_KEY = 'dominevo.v2.signing-out'
let tail: Promise<unknown> = Promise.resolve()

export async function readLeaving(): Promise<readonly string[]> {
  const raw = await AsyncStorage.getItem(LEAVING_STORAGE_KEY)
  if (raw === null) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** One write after another: two sign-outs do not drop each other's note. */
function rewrite(next: (ids: readonly string[]) => readonly string[]): Promise<void> {
  const step = tail.then(async () => {
    const ids = next(await readLeaving())
    if (ids.length === 0) await AsyncStorage.removeItem(LEAVING_STORAGE_KEY)
    else await AsyncStorage.setItem(LEAVING_STORAGE_KEY, JSON.stringify(ids))
  })
  tail = step.catch(() => undefined)
  return step
}

export const noteLeaving = (serverId: string): Promise<void> =>
  rewrite((ids) => [...ids.filter((id) => id !== serverId), serverId])

export const forgetLeaving = (serverId: string): Promise<void> => rewrite((ids) => ids.filter((id) => id !== serverId))
