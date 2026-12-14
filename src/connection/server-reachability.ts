/**
 * server-reachability — does a SAVED server's hub answer, pure (planning#1223).
 *
 * A server that is not the active one has no live connection, and its saved session may have expired: asking it
 * something authenticated mixes "the hub is down" with "my token is old". This asks only the auth-free `/health`
 * (`candidate-probe.ts`), racing every saved address at once under one short bound, like the discovery pick
 * (`hub-reach.ts`). Three answers, never a guess: before the answer the state is `unknown` (a hollow dot, no
 * claim that the hub is absent); one address answering is `reachable`; every address failing is `unreachable`.
 * "Signed out" is not here: it comes from the stored session, not the network.
 */
import { raceCandidates, type CandidateProbeDeps } from './candidate-probe.js'

export type ServerReachability = 'unknown' | 'reachable' | 'unreachable'

/** Same bound as the discovery pick: a LAN answers in tens of ms, a dead address must not hold the row. */
export const SERVER_REACH_TIMEOUT_MS = 1500

/** The answered states only: `unknown` is the absence of an answer. */
export async function probeServerReachability(
  candidates: readonly string[],
  deps: CandidateProbeDeps,
  timeoutMs: number = SERVER_REACH_TIMEOUT_MS,
): Promise<Exclude<ServerReachability, 'unknown'>> {
  if (candidates.length === 0) return 'unreachable'
  const outcome = await raceCandidates(candidates, timeoutMs, deps)
  return outcome.winner === null ? 'unreachable' : 'reachable'
}
