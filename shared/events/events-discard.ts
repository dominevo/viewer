/**
 * events-discard — what the viewer knows about a DISCARDED ("unconfirmed")
 * detection: one the birth confirmation gate retracted but the hub kept on the
 * record (planning#1377).
 *
 * A discarded record is a track plus a `discard` verdict. The viewer carries the
 * verdict as an OPTIONAL `discard` on the three row shapes it already has
 * (`EventsTrackRow`, `TrackSummary`, `ObjectEvent`), so every existing renderer
 * keeps working; WHICH rows are unconfirmed is answered by {@link isUnconfirmed}
 * and nothing else — no consumer tests the field by hand.
 *
 * Validated at the boundary: the hub that answers may be older or newer than
 * this build, so a malformed verdict is NOT a discarded row (it is `undefined`),
 * never a half-filled one.
 */

/** What an administrator says about a discarded detection. */
export type DiscardLabelValue = 'was-real' | 'correct-discard'

export interface DiscardView {
  /** The gate's reason code (`scored-below-threshold`, …) — may be a code this build has never heard of. */
  readonly reason: string
  /** Best score the detector saw, 0..1. ABSENT is unknown, never 0. */
  readonly bestScore?: number
  /** The bar the detection faced, 0..1. ABSENT is unknown, never 0. */
  readonly appliedMinConfidence?: number
  /** A notification was sent about this detection. */
  readonly notified: boolean
  /** How many repeated discards this one record stands for (>= 1). */
  readonly collapsedCount: number
  readonly label?: DiscardLabelValue
}

function isRecordLike(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

function unitScore(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : undefined
}

/** The verdict of a raw row, or `undefined` when the row is not a discarded one (or its verdict is malformed). */
export function parseDiscard(row: unknown): DiscardView | undefined {
  if (!isRecordLike(row)) return undefined
  const raw = row.discard
  if (!isRecordLike(raw)) return undefined
  if (typeof raw.reason !== 'string' || raw.reason.length === 0) return undefined
  if (typeof raw.notified !== 'boolean') return undefined
  const collapsed =
    typeof raw.collapsedCount === 'number' && Number.isFinite(raw.collapsedCount) && raw.collapsedCount >= 1
      ? Math.floor(raw.collapsedCount)
      : 1
  const bestScore = unitScore(raw.bestScore)
  const appliedMinConfidence = unitScore(raw.appliedMinConfidence)
  return {
    reason: raw.reason,
    notified: raw.notified,
    collapsedCount: collapsed,
    ...(bestScore !== undefined ? { bestScore } : {}),
    ...(appliedMinConfidence !== undefined ? { appliedMinConfidence } : {}),
    ...(raw.label === 'was-real' || raw.label === 'correct-discard' ? { label: raw.label } : {}),
  }
}

/** True for a discarded detection; narrows `discard` to present. */
export function isUnconfirmed<T extends { readonly discard?: DiscardView }>(
  item: T,
): item is T & { readonly discard: DiscardView } {
  return item.discard !== undefined
}

/** The i18n key of a reason code; a code this build does not know gets the neutral wording. */
export function discardReasonKey(code: string): string {
  switch (code) {
    case 'scored-below-threshold':
      return 'v2.discard.reason.scoredBelowThreshold'
    case 'below-detector-floor':
      return 'v2.discard.reason.belowDetectorFloor'
    default:
      return 'v2.discard.reason.unknown'
  }
}

/** A 0..1 score as a whole percent. */
export function toPercent(score: number): number {
  return Math.round(score * 100)
}

/**
 * The numbers a line can show — only the ones that exist. Never a placeholder:
 * a missing score or bar is simply not in the result.
 */
export interface DiscardNumbers {
  readonly score?: number
  readonly bar?: number
}

export function discardNumbers(discard: DiscardView): DiscardNumbers {
  return {
    ...(discard.bestScore !== undefined ? { score: toPercent(discard.bestScore) } : {}),
    ...(discard.appliedMinConfidence !== undefined ? { bar: toPercent(discard.appliedMinConfidence) } : {}),
  }
}
