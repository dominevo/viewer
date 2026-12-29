/**
 * timeline-day-paging — the pure half of the core Timeline's day paging.
 *
 * The camera timeline walks back one day each time the scroll comes within a
 * viewport of the oldest end (`nearOldestEnd`, `lookback-walk.ts`), up to
 * `MAX_LOOKBACK_DAYS`. The core `Timeline` does the same for a consumer that
 * hands it `loadDay`: this module says WHICH day to ask for next and merges
 * what came back, so the component keeps only the latch and the state.
 */
import { dayBounds } from '../../../../lib/local-day.js'
import { nearOldestEnd } from '../lookback-walk.js'
import { epochToOffset } from '../../../../timeline/timeline-geometry.js'
import { timelineMaxScrollOffsetPx } from '../../../../timeline/timeline-content-height.js'
import type { TimelineItem } from '../timeline-item.js'
import { MAX_LOOKBACK_DAYS } from './use-timeline-day-window.js'

/**
 * The local midnight of the day to load next: the day just older than the
 * oldest edge the axis spans. A mid-day edge names its own day (its older part
 * is not covered; the items it repeats are dropped by id).
 */
export function nextDayStartMs(oldestEdgeMs: number): number {
  return dayBounds(oldestEdgeMs - 1).startMs
}

export interface DayPagingInput {
  readonly offsetY: number
  readonly viewportHeightPx: number
  readonly topMs: number
  readonly zoomIndex: number
  /** The oldest instant the axis spans now. */
  readonly oldestEdgeMs: number
  /** Days paged in so far (beyond the consumer's own window). */
  readonly pagedDays: number
}

/** The day to ask for now, or null (not near the oldest end yet, no room, or the 30-day cap). */
export function dayToLoad(input: DayPagingInput): number | null {
  if (input.viewportHeightPx <= 0 || input.pagedDays >= MAX_LOOKBACK_DAYS) return null
  const maxScrollPx = timelineMaxScrollOffsetPx({
    indicatorOffsetPx: 0,
    dayHeightPx: Math.max(input.viewportHeightPx, epochToOffset(input.oldestEdgeMs, input.topMs, input.zoomIndex)),
    contentBottomInsetPx: 0,
    viewportHeightPx: input.viewportHeightPx,
  })
  const near = nearOldestEnd({
    offsetY: input.offsetY,
    maxScrollPx,
    viewportHeightPx: input.viewportHeightPx,
    compressed: false,
  })
  return near ? nextDayStartMs(input.oldestEdgeMs) : null
}

/** The consumer's items first, then every paged day's; one entry per id (the first wins). */
export function mergePagedItems(
  own: readonly TimelineItem[],
  paged: ReadonlyMap<number, readonly TimelineItem[]>,
): readonly TimelineItem[] {
  if (paged.size === 0) return own
  const seen = new Set<string>()
  const out: TimelineItem[] = []
  for (const list of [own, ...paged.values()]) {
    for (const item of list) {
      if (seen.has(item.id)) continue
      seen.add(item.id)
      out.push(item)
    }
  }
  return out
}
