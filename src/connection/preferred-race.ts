/**
 * preferred-race — the route pass of a person who set a preferred route
 * (planning#1768).
 *
 * The preferred address is asked first, alone. When it fails, or has not
 * answered after {@link PREFERRED_HEAD_START_MS}, the other known addresses
 * race exactly as they do on Automatic. A preferred answer still wins while
 * they race. Once one of them has answered, a silent preferred address is
 * waited for up to {@link PREFERRED_HOLD_MS} from the start of the pass, and
 * its probe stays open: the caller takes the route back when it answers late.
 *
 * Pure of React and react-native: the race itself is injected.
 */
import {
  isUnfinishedProbe,
  UNFINISHED_PROBE_ERROR,
  type CandidateProbeResult,
  type CandidateRaceOutcome,
} from './candidate-probe.js'

/** A LAN or tunnel health answer takes tens of ms: one that is in time never makes the others be asked. */
export const PREFERRED_HEAD_START_MS = 300

/** Longest a silent preferred address delays one that already answered. Shorter than the probe itself. */
export const PREFERRED_HOLD_MS = 1000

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
  readonly holdMs: number
  /** As in `raceCandidates`, with the preferred result added when it had settled. */
  readonly onLate: (results: readonly CandidateProbeResult[]) => void
  readonly onFallbackStart: (preferredSettled: boolean) => void
}

export interface PreferredRaceOutcome extends CandidateRaceOutcome {
  /** The preferred probe, when the others were adopted before it settled. */
  readonly pendingPreferred: Promise<CandidateProbeResult> | null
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

export async function racePreferred(input: PreferredRaceInput): Promise<PreferredRaceOutcome> {
  const { preferred, others, run, holdMs, onLate, onFallbackStart } = input
  const startedAt = Date.now()
  let settled: CandidateProbeResult | null = null
  const first: Promise<CandidateProbeResult> = run([preferred], () => {}).then(({ results }) => {
    const result = results[0] ?? unfinished(preferred, startedAt)
    settled = result
    return result
  })
  const alone = (result: CandidateProbeResult): PreferredRaceOutcome => ({
    winner: result.ok ? preferred : null,
    results: [result],
    pendingPreferred: null,
  })

  const early = await within(first, PREFERRED_HEAD_START_MS)
  if (early !== null && (early.ok || others.length === 0)) return alone(early)
  if (others.length === 0) return alone(await first)

  onFallbackStart(early !== null)
  let atDecision: CandidateProbeResult | null = null
  const rest = run(others, (all) => onLate(atDecision === null ? all : [atDecision, ...all]))
  const merged = (result: CandidateProbeResult, outcome: CandidateRaceOutcome): PreferredRaceOutcome => {
    if (!isUnfinishedProbe(result)) atDecision = result
    return {
      winner: result.ok ? preferred : outcome.winner,
      results: [result, ...outcome.results],
      pendingPreferred: isUnfinishedProbe(result) ? first : null,
    }
  }

  const leader = await Promise.race([
    first.then((result) => ({ result, outcome: null })),
    rest.then((outcome) => ({ result: null, outcome })),
  ])
  if (leader.outcome === null) {
    // Answered while the others were still racing: they are not waited for.
    if (leader.result.ok) return alone(leader.result)
    return merged(leader.result, await rest)
  }
  if (leader.outcome.winner === null) return merged(await first, leader.outcome)
  const held = settled ?? (await within(first, Math.max(0, holdMs - (Date.now() - startedAt))))
  return merged(held ?? unfinished(preferred, startedAt), leader.outcome)
}

function unfinished(url: string, startedAt: number): CandidateProbeResult {
  return { url, ok: false, ms: Math.round(Date.now() - startedAt), status: null, error: UNFINISHED_PROBE_ERROR }
}
