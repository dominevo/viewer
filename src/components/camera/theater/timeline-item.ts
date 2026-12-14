/**
 * TimelineItem — the neutral entry the timeline scroller draws.
 *
 * The camera timeline draws `ObjectEvent`s grouped into `PositionedCluster`s.
 * Anything else that wants to ride the same scroller (a notification entry, an
 * export) needs a shape that does not name a camera detection. This is that
 * shape, plus the pure adapters from the camera types, so a consumer maps its
 * own data to an item once and never touches `ObjectEvent`.
 *
 * The camera timeline keeps drawing its own types; the core `Timeline` (a plugin's
 * entry point) takes items and maps them back with {@link timelineItemToEvent}.
 */
import type { ObjectEvent, PositionedCluster } from './event-cluster.js'

/** Where a card's picture comes from; every field is optional, as on the event. */
export interface TimelineItemThumbnail {
  readonly url?: string
  readonly mintUrl?: string
  readonly fallbackId?: string
}

export interface TimelineItem {
  readonly id: string
  /** The instant the entry is placed at on the time axis. */
  readonly atMs: number
  /** End of the span the entry covers, when it has one. */
  readonly endMs?: number
  /** Kind key (an event class today); drives the accent colour and the caption fallback. */
  readonly kind: string
  readonly deviceId: number
  /** The entry's own caption, when it carries one; null falls back to the kind. */
  readonly caption: string | null
  readonly thumbnail: TimelineItemThumbnail | null
  /** The entries a merged card stands for; empty for a single entry. */
  readonly members: readonly TimelineItem[]
}

function thumbnailOf(event: ObjectEvent): TimelineItemThumbnail | null {
  const thumbnail: { url?: string; mintUrl?: string; fallbackId?: string } = {}
  if (event.thumbnailUrl !== undefined) thumbnail.url = event.thumbnailUrl
  else if (event.mediaUrl !== undefined) thumbnail.url = event.mediaUrl
  if (event.thumbnailMintUrl !== undefined) thumbnail.mintUrl = event.thumbnailMintUrl
  if (event.mediaFallbackId !== undefined) thumbnail.fallbackId = event.mediaFallbackId
  return Object.keys(thumbnail).length === 0 ? null : thumbnail
}

/** One detection becomes one item. A span is carried only when the event has an end. */
export function objectEventToItem(event: ObjectEvent): TimelineItem {
  return {
    id: event.id,
    atMs: event.timestamp,
    ...(event.endTimestamp === undefined ? {} : { endMs: event.endTimestamp }),
    kind: event.className,
    deviceId: event.deviceId,
    caption: event.subLabel ?? event.label ?? null,
    thumbnail: thumbnailOf(event),
    members: [],
  }
}

/** A merged card becomes one item over its anchor, its span and its members. */
export function clusterToItem(cluster: PositionedCluster): TimelineItem {
  const anchor = objectEventToItem(cluster.anchorEvent)
  return {
    ...anchor,
    id: cluster.id,
    atMs: cluster.anchorMs,
    endMs: cluster.endMs,
    members: cluster.events.map(objectEventToItem),
  }
}

/**
 * The inverse of {@link objectEventToItem}, for the scroller that still draws
 * events: an item becomes one event carrying its kind, caption and picture
 * address, and keeps its id so a press resolves back to the item.
 */
export function timelineItemToEvent(item: TimelineItem): ObjectEvent {
  return {
    id: item.id,
    deviceId: item.deviceId,
    timestamp: item.atMs,
    ...(item.endMs === undefined ? {} : { endTimestamp: item.endMs }),
    className: item.kind,
    ...(item.caption === null ? {} : { label: item.caption }),
    ...(item.thumbnail?.url === undefined ? {} : { thumbnailUrl: item.thumbnail.url }),
    ...(item.thumbnail?.mintUrl === undefined ? {} : { thumbnailMintUrl: item.thumbnail.mintUrl }),
    ...(item.thumbnail?.fallbackId === undefined ? {} : { mediaFallbackId: item.thumbnail.fallbackId }),
  }
}
