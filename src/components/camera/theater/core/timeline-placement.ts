/**
 * timeline-placement — how entries become cards on the scroller.
 *
 * The camera timeline MERGES: detections that fall inside one card's band
 * become one card with a carousel (`clusterByZoom`). A timeline of entries that
 * must each stay their own card (one notification, one export) does not merge:
 * every entry is one card, and a card that would overlap the one above it is
 * pushed below it. The option is the core's `merge` flag; cameras pass `true`.
 */
import {
  clusterByZoom,
  pickImportantEvent,
  type ClusterByZoomInput,
  type ObjectEvent,
  type PositionedCluster,
} from '../event-cluster.js'
import { epochToOffset } from '../../../../timeline/timeline-geometry.js'

export interface PlacementInput extends ClusterByZoomInput {
  /** `true` folds near neighbours into one card; `false` keeps one card per entry. */
  readonly merge: boolean
}

/**
 * One card per entry, newest first.
 *
 * A card sits at its entry's true offset, or directly under the previous card
 * plus the gap when that offset would overlap it — pushed down, never up, so
 * the order of time is the order on screen. The card keeps the entry's true
 * time (`anchorMs`, `startMs`, `endMs`) whatever its position.
 */
export function placeUnmerged(
  events: readonly ObjectEvent[],
  { topMs, zoomIndex, sizePx, gapPx }: ClusterByZoomInput,
): PositionedCluster[] {
  const newestFirst = [...events].sort((a, b) => b.timestamp - a.timestamp)
  const placed: PositionedCluster[] = []
  let minTopPx = Number.NEGATIVE_INFINITY
  for (const event of newestFirst) {
    const topPx = Math.max(epochToOffset(event.timestamp, topMs, zoomIndex), minTopPx)
    placed.push({
      id: event.id,
      events: [event],
      carouselEvents: [event],
      representative: event,
      anchorEvent: event,
      anchorMs: event.timestamp,
      importantEvent: pickImportantEvent([event], event),
      classes: [event.className],
      labels: event.label !== undefined && event.label.length > 0 ? [event.label] : [],
      startMs: event.timestamp,
      endMs: event.timestamp,
      topPx,
      heightPx: sizePx,
    })
    minTopPx = topPx + sizePx + gapPx
  }
  return placed
}

/** The core's one placement entry point: merged cards, or one card per entry. */
export function placeCards(
  events: readonly ObjectEvent[],
  { merge, ...geometry }: PlacementInput,
): PositionedCluster[] {
  return merge ? clusterByZoom(events, geometry) : placeUnmerged(events, geometry)
}
