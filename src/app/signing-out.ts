/**
 * The sign-outs a person makes (planning#1756). A certificate try for a saved server runs on its own, and a sign-out
 * that is under way, or was made while the try ran, wins over it: the session is not opened again.
 */
const started = new Map<string, number>()
const running = new Map<string, number>()
const countOf = (of: Map<string, number>, serverId: string): number => of.get(serverId) ?? 0

/** The person is signing out of `serverId`; call what it answers when that has ended. */
export function beginSignOut(serverId: string): () => void {
  started.set(serverId, countOf(started, serverId) + 1)
  running.set(serverId, countOf(running, serverId) + 1)
  let ended = false
  return () => {
    if (ended) return
    ended = true
    running.set(serverId, countOf(running, serverId) - 1)
  }
}

/** Answers, from here on, whether a sign-out of `serverId` is under way or was made. */
export function signOutSince(serverId: string): () => boolean {
  const before = countOf(started, serverId)
  return () => countOf(running, serverId) > 0 || countOf(started, serverId) !== before
}
