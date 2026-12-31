/**
 * preferred-race — the route pass of a person who set a preferred route
 * (planning#1768).
 *
 * The preferred address is asked first, alone. When it fails, or has not
 * answered after {@link PREFERRED_HEAD_START_MS}, the other known addresses
 * race exactly as they do on Automatic. A preferred answer still wins while
 * they race. Nothing is decided against a silent preferred address before its
 * probe ends: it is held for the whole probe, with the others already asked, so
 * the pass moves the transport at most once.
 *
 * Pure of React and react-native: the race itself is injected.
 */
import {
  UNFINISHED_PROBE_ERROR,
  type CandidateProbeResult,
  type CandidateRaceOutcome,
} from './candidate-probe.js'

/** A LAN or tunnel health answer takes tens of ms: one that is in time never makes the others be asked. */
export const PREFERRED_HEAD_START_MS = 300

/** What Settings can say about a preferred route that is not answering. */
export type PreferredRouteFailure = 'certificate' | 'no-answer'

/**
 * `certificate` only when the platform's own error names it. A generic network
 * error says nothing about why, and the same host answering over plain http is
 * no proof: a closed https port looks the same.
 */
export function preferredRouteFailure(result: CandidateProbeResult): PreferredRouteFailure | null {
  if (result.ok) return null
  const named = /certificat|certpath|\.cert\.|trust anchor|sslpeerunverified/i.test(result.error ?? '')
  return named ? 'certificate' : 'no-answer'
}

export type RaceRun = (
  urls: readonly string[],
  onLate: (results: readonly CandidateProbeResult[]) => void,
) => Promise<CandidateRaceOutcome>

export interface PreferredRaceInput {
  readonly preferred: string
  /** The other known addresses, already filtered as Automatic filters them. */
  readonly others: readonly string[]
  readonly run: RaceRun
  /** As in `raceCandidates`, always with the preferred result added: it waits for the preferred probe. */
  readonly onLate: (results: readonly CandidateProbeResult[]) => void
  readonly onFallbackStart: (preferredSettled: boolean) => void
}

/** `promise`, or `null` when `ms` passed first. The timer never outlives the answer. */
function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms)
    void promise.then((value) => {
      clearTimeout(timer)
      resolve(value)
    })
  })
}

export async function racePreferred(input: PreferredRaceInput): Promise<CandidateRaceOutcome> {
  const { preferred, others, run, onLate, onFallbackStart } = input
  const startedAt = Date.now()
  const first: Promise<CandidateProbeResult> = run([preferred], () => {}).then(
    ({ results }) => results[0] ?? unfinished(preferred, startedAt),
  )
  const alone = (result: CandidateProbeResult): CandidateRaceOutcome => ({
    winner: result.ok ? preferred : null,
    results: [result],
  })

  const early = await within(first, PREFERRED_HEAD_START_MS)
  if (early !== null && (early.ok || others.length === 0)) return alone(early)
  if (others.length === 0) return alone(await first)

  onFallbackStart(early !== null)
  const rest = run(others, (all) => void first.then((result) => onLate([result, ...all])))
  // Answered while the others were still racing: they are not waited for.
  const leader = await Promise.race([first, rest.then(() => null)])
  if (leader?.ok) return alone(leader)
  const [result, outcome] = await Promise.all([first, rest])
  return { winner: result.ok ? preferred : outcome.winner, results: [result, ...outcome.results] }
}

function unfinished(url: string, startedAt: number): CandidateProbeResult {
  return { url, ok: false, ms: Math.round(Date.now() - startedAt), status: null, error: UNFINISHED_PROBE_ERROR }
}
