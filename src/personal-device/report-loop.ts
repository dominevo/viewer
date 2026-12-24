/**
 * One report at a time, and nothing that arrives meanwhile is lost (planning#1317).
 *
 * A position, a crossing or a setup that comes in during a report asks for ONE more afterwards, however many come in.
 * The same loop sends the rest of a trail that needs several batches, and tries a report again that the hub did not
 * take. Between two reports it waits out the hub's spacing. It is bounded: what is left is on disk and goes at the
 * next wake.
 */
import type { ReportTrigger } from './cadence.js'
import type { ReportOutcome } from './reporter.js'

export const MAX_FOLLOW_UPS = 12
/** In a row, for a report the hub did not take or that did not arrive. */
export const MAX_RETRIES = 2

export interface ReportLoopDeps {
  /** A loop starts: what the reports of the last one taught no longer counts. */
  readonly begin: () => void
  readonly run: (trigger: ReportTrigger) => Promise<ReportOutcome>
  /** Resolves once the hub's spacing allows another report. */
  readonly spacing: () => Promise<void>
  /** Positions are still waiting on disk. */
  readonly waiting: () => Promise<boolean>
}

/**
 * These bring news of their own, the higher the more it asks for; the others are served by the report already running.
 * A setup is the operator's own switch: it reads where the phone is now, which also covers a crossing.
 */
function newsRank(trigger: ReportTrigger | null): number {
  if (trigger === 'setup') return 3
  if (trigger === 'region') return 2
  return trigger === 'location-update' ? 1 : 0
}

function isRetryable(outcome: ReportOutcome): boolean {
  return outcome.kind === 'refused' || (outcome.kind === 'failed' && outcome.retry)
}

export function createReportLoop(deps: ReportLoopDeps): (trigger: ReportTrigger) => Promise<ReportOutcome> {
  let running: Promise<ReportOutcome> | null = null
  let news: ReportTrigger | null = null

  async function nextTrigger(outcome: ReportOutcome, retries: number): Promise<ReportTrigger | null> {
    const arrived = news
    news = null
    // Always their own report: the arrive / leave moment, and the choice the operator just made.
    if (arrived === 'region' || arrived === 'setup') return arrived
    // The old registration's positions are gone: read where the phone is now for the new one.
    if (outcome.kind === 'registered-again') return 'setup'
    if (outcome.kind === 'split') return 'rest-of-trail'
    if (outcome.kind === 'sent' && outcome.left > 0) return 'rest-of-trail'
    const again = isRetryable(outcome) && retries <= MAX_RETRIES
    if (arrived === null && !again) return null
    // The report that just went may have carried the new fix already.
    return (await deps.waiting()) ? (arrived ?? 'rest-of-trail') : null
  }

  async function loop(first: ReportTrigger): Promise<ReportOutcome> {
    deps.begin()
    if (newsRank(first) > 0) await deps.spacing()
    let outcome = await deps.run(first)
    let retries = 0
    for (let i = 0; i < MAX_FOLLOW_UPS; i += 1) {
      retries = isRetryable(outcome) ? retries + 1 : 0
      const next = await nextTrigger(outcome, retries)
      if (next === null) break
      await deps.spacing()
      outcome = await deps.run(next)
    }
    return outcome
  }

  return (trigger) => {
    if (running !== null) {
      if (newsRank(trigger) > newsRank(news)) news = trigger
      return running
    }
    news = null
    running = loop(trigger).finally(() => {
      running = null
    })
    return running
  }
}
