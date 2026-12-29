import { mergeRanges, type TimeRange } from '../timeline/coverage.js'

/** A per-profile availability span as returned by recording.getAvailability. */
export interface AvailabilitySpan {
  readonly profile: string
  readonly startMs: number
  readonly endMs: number
}

/** Flatten per-profile spans into a single merged, sorted, non-overlapping
 *  coverage set for the timeline ("has footage" bands). Profile is irrelevant
 *  for coverage — any profile present means footage exists. */
export function availabilityToCoverage(spans: readonly AvailabilitySpan[]): TimeRange[] {
  return mergeRanges(spans.map((s) => ({ startMs: s.startMs, endMs: s.endMs })))
}
