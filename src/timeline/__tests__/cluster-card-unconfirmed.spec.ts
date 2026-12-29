// @vitest-environment jsdom
import React from 'react'
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../app/i18n.js'
import { mountScreen } from '../../testing/mount.js'
import { ClusterCard } from '../ClusterCard.js'
import type { ObjectEvent, PositionedCluster } from '../event-cluster.js'
import type { DiscardView } from '../../../shared/events/events-discard.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule())

afterEach(cleanup)

const DISCARD: DiscardView = {
  reason: 'scored-below-threshold',
  bestScore: 0.52,
  appliedMinConfidence: 0.6,
  notified: true,
  collapsedCount: 1,
}

function event(id: string, discard?: DiscardView): ObjectEvent {
  return { id, deviceId: 5, timestamp: 1_000, className: 'person', ...(discard !== undefined ? { discard } : {}) }
}

function cluster(events: readonly ObjectEvent[]): PositionedCluster {
  const first = events[0]!
  return {
    id: 'c1', events, carouselEvents: events, representative: first, anchorEvent: first, anchorMs: 1_000,
    importantEvent: first, classes: ['person'], labels: [], startMs: 1_000, endMs: 1_000, topPx: 0, heightPx: 120,
  }
}

function text(events: readonly ObjectEvent[]): { body: string; badges: number; side: number } {
  mountScreen(React.createElement(ClusterCard, { renderThumb: () => React.createElement('span'), cluster: cluster(events), width: 360, onPress: () => undefined }), {})
  return {
    body: document.body.textContent ?? '',
    badges: document.body.querySelectorAll('[data-testid="unconfirmed-badge"]').length,
    side: document.body.querySelectorAll('[data-testid="unconfirmed-side"]').length,
  }
}

describe('an unconfirmed card', () => {
  it('one event: badge, Notified tag, reason and "52% of 60%" beside the thumbnail', () => {
    const out = text([event('d1', DISCARD)])
    expect(out.badges).toBe(1)
    expect(out.side).toBe(1)
    expect(out.body).toContain(i18n.t('v2.discard.badge'))
    expect(out.body).toContain(i18n.t('v2.discard.notified'))
    expect(out.body).toContain(i18n.t('v2.discard.reason.scoredBelowThreshold'))
    expect(out.body).toContain('52% of 60%')
  })

  it('no Notified tag when it was not notified, and only the numbers that exist', () => {
    const out = text([event('d1', { ...DISCARD, notified: false, appliedMinConfidence: undefined })])
    expect(out.body).not.toContain(i18n.t('v2.discard.notified'))
    expect(out.body).toContain('52%')
    expect(out.body).not.toContain(' of ')
    expect(out.body).not.toContain('NaN')
  })

  it('neither number: no score line at all', () => {
    const out = text([event('d1', { reason: 'below-detector-floor', notified: false, collapsedCount: 1 })])
    expect(out.body).toContain(i18n.t('v2.discard.reason.belowDetectorFloor'))
    expect(out.body).not.toMatch(/\d%/)
  })

  it('an unknown reason code reads neutrally, never the raw code', () => {
    const out = text([event('d1', { ...DISCARD, reason: 'brand-new-code' })])
    expect(out.body).toContain(i18n.t('v2.discard.reason.unknown'))
    expect(out.body).not.toContain('brand-new-code')
  })

  it('a collapsed record continues the score line with the seen count, also without a score', () => {
    const withScore = text([event('d1', { ...DISCARD, collapsedCount: 3 })])
    expect(withScore.body).toContain('52% of 60% · Seen 3 times')
    cleanup()
    const bare = text([event('d1', { reason: 'below-detector-floor', notified: false, collapsedCount: 3 })])
    expect(bare.body).toContain('Seen 3 times')
    expect(bare.body).not.toContain(' · Seen')
  })

  it('a collapsed record shows ×N on the badge', () => {
    const out = text([event('d1', { ...DISCARD, collapsedCount: 4 })])
    expect(out.body).toContain(`${i18n.t('v2.discard.badge')} ×4`)
  })

  it('several events: a badge on each unconfirmed thumbnail and NO side block', () => {
    const out = text([event('d1', DISCARD), event('d2', DISCARD), event('c1')])
    expect(out.side).toBe(0)
    expect(out.badges).toBe(2)
    expect(out.body).not.toContain('52% of 60%')
  })

  it('a confirmed card carries none of it', () => {
    const out = text([event('c1')])
    expect(out.badges).toBe(0)
    expect(out.side).toBe(0)
  })
})
