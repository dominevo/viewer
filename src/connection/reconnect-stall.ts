/**
 * reconnect-stall — when a socket that stays down gets a new pass over the
 * known addresses (planning#1776).
 *
 * The transport redials the address it was given for ever and moves only when
 * it is told to, and the route pass used to run only once a connection
 * existed. A person who left the network their address belongs to therefore
 * stayed on it until the app was restarted. The controller now counts how long
 * the socket has been down and, past a short wait, asks the known addresses
 * again — then again with longer pauses, for as long as the app is in front
 * and not connected.
 *
 * Pure: the timings and the vocabulary of the trace line. The timer lives in
 * `system-controller.ts`.
 */

/**
 * How long the socket may stay down before the first pass.
 *
 * Longer than everything the app does to its own socket: a switch of address
 * or a token renewal reconnects in well under a second, and the "offline"
 * banner waits 3 s. Short enough that a person who walked out of the door is
 * not looking at a spinner for long.
 */
export const STALL_FIRST_MS = 4_000

/** The longest pause between two passes: a pass costs one health request per known address. */
export const STALL_MAX_MS = 30_000

/**
 * The wait after the platform reported a change of network. The report comes in
 * bursts and ahead of the new link being usable, so the pass waits for the last
 * one of a burst.
 */
export const NETWORK_CHANGE_MS = 1_000

/** The pause before pass number `attempt` (0 = the first): doubling, up to the ceiling. */
export function stallDelayMs(attempt: number): number {
  const doublings = Math.max(0, Math.min(attempt, 10))
  return Math.min(STALL_MAX_MS, STALL_FIRST_MS * 2 ** doublings)
}

/** The slice of a network report the watch reads. */
export interface NetworkReport {
  readonly type: string
  readonly isConnected: boolean | null
}

/**
 * Is `next` another network than `previous`? The first report of a session is
 * the network the app started on, not a change, and a report that repeats the
 * kind of link (signal strength, a refreshed detail) is not one either.
 */
export function isNetworkChange(previous: NetworkReport | null, next: NetworkReport): boolean {
  if (previous === null) return false
  return previous.type !== next.type || previous.isConnected !== next.isConnected
}

/** What started the wait a pass came out of; `backoff` = the pass before it found nothing. */
export type ReconnectTrigger = 'drop' | 'foreground' | 'retry' | 'network' | 'backoff'

/**
 * How a pass ended: the transport `moved` to another address, was rebuilt or
 * left on the `same-address`, got `no-answer` from any address, or the pass was
 * `held` (the app left meanwhile) or `disposed`.
 */
export type ReconnectOutcome = 'moved' | 'same-address' | 'no-answer' | 'held' | 'disposed'

/**
 * May a pass the app started on its own ask `url`? Only an https address, or
 * the address the transport is already on.
 *
 * The health question carries no proof of who answers, and the address that
 * wins it is handed the session. A plain-http address of the home network
 * means somebody else's device on another network, and these passes run every
 * few seconds wherever the phone is. The person's own Retry asks every known
 * address, as the ordinary race does. Both arguments are normalised base URLs.
 */
export function mayAskUnprompted(url: string, inUse: string): boolean {
  return url === inUse || /^https:\/\//i.test(url)
}

/**
 * How old an attempt of the transport must be before a pass replaces it.
 *
 * When the address in use answers the health question while its socket is
 * down, the pass rebuilds the socket — but not over an attempt that is still
 * running, which is what a slow link looks like. The address answered within
 * the 1.5 s of the race, so an attempt to the same address that is still open
 * after ten times that is not slow, it is stuck. The passes run at 4, 12 and
 * 28 s after a drop: the first two wait for a running attempt, the third does
 * not.
 */
export const REBUILD_AFTER_CONNECTING_MS = 15_000
