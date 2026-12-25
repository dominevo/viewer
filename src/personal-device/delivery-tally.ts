/**
 * What the background delivery did since the last line the hub got about it (planning#1317).
 *
 * A wake that finds no connection cannot say so at that moment, and the log queue dies with the process: the counts
 * are kept on disk and go out as ONE line after a report was accepted. At most once an hour while all is well, every
 * five minutes when something was lost or late. Counts only: never a coordinate, a place or its name.
 */
import type { ReportOutcome } from './reporter.js'

const QUIET_LINE_GAP_MS = 60 * 60 * 1000
const TROUBLE_LINE_GAP_MS = 5 * 60 * 1000

export interface DeliveryTally {
  /** Positions written to disk, and places crossed. */
  readonly fixes: number
  readonly crossings: number
  /** Reports by how they ended. */
  readonly sent: number
  readonly noHub: number
  readonly failed: number
  readonly refused: number
  /** Reports iOS was given to finish by itself; one that arrives counts as sent later. */
  readonly handedOver: number
  /** Positions the accepted reports carried, and the longest one of them had waited. */
  readonly sentFixes: number
  readonly longestWaitMs: number
  /** Positions deleted without being sent. */
  readonly dropped: number
  readonly lastFailure: string | null
  /** Ms epoch of the last line, kept across lines. */
  readonly lineAt: number
}

export const EMPTY_TALLY: DeliveryTally = {
  fixes: 0,
  crossings: 0,
  sent: 0,
  noHub: 0,
  failed: 0,
  refused: 0,
  handedOver: 0,
  sentFixes: 0,
  longestWaitMs: 0,
  dropped: 0,
  lastFailure: null,
  lineAt: 0,
}

export function countOutcome(tally: DeliveryTally, outcome: ReportOutcome): DeliveryTally {
  switch (outcome.kind) {
    case 'sent':
      return {
        ...tally,
        sent: tally.sent + 1,
        sentFixes: tally.sentFixes + outcome.carried,
        longestWaitMs: Math.max(tally.longestWaitMs, outcome.longestWaitMs),
      }
    case 'no-hub':
      return { ...tally, noHub: tally.noHub + 1 }
    case 'failed':
      return { ...tally, failed: tally.failed + 1, lastFailure: outcome.reason }
    case 'refused':
      return { ...tally, refused: tally.refused + 1, lastFailure: outcome.reason }
    case 'split':
      return { ...tally, refused: tally.refused + 1, dropped: tally.dropped + outcome.dropped, lastFailure: 'invalid' }
    case 'handed-over':
      return { ...tally, handedOver: tally.handedOver + 1 }
    case 'gated':
    case 'empty':
    case 'registered-again':
      return tally
  }
}

export function lineDue(tally: DeliveryTally, now: number): boolean {
  const trouble = tally.noHub + tally.failed + tally.refused + tally.dropped > 0
  const elapsed = now - tally.lineAt
  // A clock set back must not silence the line.
  return elapsed < 0 || elapsed >= (trouble ? TROUBLE_LINE_GAP_MS : QUIET_LINE_GAP_MS)
}

export function parseTally(raw: unknown): DeliveryTally {
  if (typeof raw !== 'object' || raw === null) return EMPTY_TALLY
  const count = (key: keyof DeliveryTally): number => {
    const value: unknown = Reflect.get(raw, key)
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
  }
  const lastFailure: unknown = Reflect.get(raw, 'lastFailure')
  return {
    fixes: count('fixes'),
    crossings: count('crossings'),
    sent: count('sent'),
    noHub: count('noHub'),
    failed: count('failed'),
    refused: count('refused'),
    handedOver: count('handedOver'),
    sentFixes: count('sentFixes'),
    longestWaitMs: count('longestWaitMs'),
    dropped: count('dropped'),
    lastFailure: typeof lastFailure === 'string' ? lastFailure : null,
    lineAt: count('lineAt'),
  }
}
