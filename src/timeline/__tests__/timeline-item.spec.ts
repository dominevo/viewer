import { describe, it, expect } from 'vitest'
import { clusterToItem, objectEventToItem, timelineItemToEvent } from '../timeline-item.js'
import type { ObjectEvent, PositionedCluster } from '../event-cluster.js'

const EVENT: ObjectEvent = { id: 'e1', deviceId: 5, timestamp: 1_000, className: 'person' }

describe('objectEventToItem', () => {
  it('maps the identity, the instant and the kind', () => {
    expect(objectEventToItem(EVENT)).toEqual({
      id: 'e1',
      atMs: 1_000,
      kind: 'person',
      deviceId: 5,
      caption: null,
      thumbnail: null,
      members: [],
    })
  })

  it('carries a span only when the event has an end', () => {
    expect('endMs' in objectEventToItem(EVENT)).toBe(false)
    expect(objectEventToItem({ ...EVENT, endTimestamp: 4_000 }).endMs).toBe(4_000)
  })

  it('prefers the identity text over the sub-class label for the caption', () => {
    expect(objectEventToItem({ ...EVENT, label: 'adult', subLabel: 'Anna' }).caption).toBe('Anna')
    expect(objectEventToItem({ ...EVENT, label: 'adult' }).caption).toBe('adult')
  })

  it('maps the picture addresses and leaves absent ones absent', () => {
    const item = objectEventToItem({ ...EVENT, thumbnailMintUrl: 'mint', mediaFallbackId: 'fb', mediaUrl: 'm' })
    expect(item.thumbnail).toEqual({ url: 'm', mintUrl: 'mint', fallbackId: 'fb' })
    expect(objectEventToItem({ ...EVENT, thumbnailUrl: 't', mediaUrl: 'm' }).thumbnail).toEqual({ url: 't' })
  })
})

describe('clusterToItem', () => {
  it('stands for the anchor, the span and every member', () => {
    const other: ObjectEvent = { ...EVENT, id: 'e2', timestamp: 2_000 }
    const cluster: PositionedCluster = {
      id: 'c1',
      events: [EVENT, other],
      carouselEvents: [EVENT, other],
      representative: EVENT,
      anchorEvent: EVENT,
      anchorMs: 1_000,
      importantEvent: EVENT,
      classes: ['person'],
      labels: [],
      startMs: 1_000,
      endMs: 2_000,
      topPx: 0,
      heightPx: 10,
    }
    const item = clusterToItem(cluster)
    expect(item.id).toBe('c1')
    expect(item.atMs).toBe(1_000)
    expect(item.endMs).toBe(2_000)
    expect(item.members.map((m) => m.id)).toEqual(['e1', 'e2'])
  })
})

describe('timelineItemToEvent', () => {
  it('is the inverse of objectEventToItem for what an item carries', () => {
    const event: ObjectEvent = { ...EVENT, endTimestamp: 4_000, label: 'adult', thumbnailUrl: 't', thumbnailMintUrl: 'mint', mediaFallbackId: 'fb' }
    expect(timelineItemToEvent(objectEventToItem(event))).toEqual(event)
  })

  it('keeps the id, so a press resolves back to the item', () => {
    expect(timelineItemToEvent(objectEventToItem(EVENT)).id).toBe('e1')
  })
})
