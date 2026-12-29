/**
 * @vitest-environment jsdom
 *
 * What a card draws comes from the owner of the timeline, and it passes through the scroller (planning#909): the
 * picture, the menu a hold opens, the progress of the clip that runs.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup } from '@testing-library/react'

import { mountScreen } from '../../testing/mount.js'
import type { ClusterCardParts, ClusterCardPlayback } from '../ClusterCard.js'
import { clusterByZoom, type ObjectEvent } from '../event-cluster.js'
import { TimelineScroller } from '../TimelineScroller.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const T0 = Date.parse('2026-09-07T10:00:00Z')
const EVENTS: readonly ObjectEvent[] = ['a', 'b', 'c'].map((id, i) => ({ id, trackId: `t${id}`, deviceId: 101, className: 'person', timestamp: T0 - i * 2_000 }))
const PLAYBACK: ClusterCardPlayback = { progress: { kind: 'known', fraction: 0.4 } }

const part = (name: string): React.JSX.Element => React.createElement('div', { 'data-part': name })
const PARTS: ClusterCardParts = {
  renderThumb: () => part('thumb'),
  renderHoldMenu: ({ event }) => part(`menu-${event.id}`),
  renderClipProgress: ({ playback }) => part(playback === PLAYBACK ? 'progress' : 'progress of another clip'),
}

function drawn(running: boolean): readonly string[] {
  const clusters = clusterByZoom(EVENTS, { topMs: T0 + 1_000, zoomIndex: 0, sizePx: 200, gapPx: 8 })
  const { container } = mountScreen(
    React.createElement(TimelineScroller, {
      topMs: T0 + 1_000,
      zoomIndex: 0,
      dayWindow: { from: T0 - 3_600_000, to: T0 + 1_000 },
      clusters,
      activity: { recording: [], motion: [], audio: [] },
      showMotionLane: false,
      showAudioLane: false,
      cardWidth: 360,
      viewportHeight: 600,
      indicatorOffsetPx: 60,
      isLive: true,
      onScroll: () => undefined,
      onClusterPress: () => undefined,
      enableClusterActions: true,
      clipPlaybackByCardId: running ? new Map(clusters.map((c) => [c.id, PLAYBACK])) : undefined,
      ...PARTS,
    }),
  )
  return [...container.ownerDocument.querySelectorAll('[data-part]')].map((n) => n.getAttribute('data-part') ?? '')
}

describe('the scroller hands its cards what their owner draws', () => {
  it('the picture and the hold menu of each entry', () => {
    const parts = drawn(false)
    expect(parts.filter((p) => p === 'thumb')).toHaveLength(3)
    expect(parts.filter((p) => p.startsWith('menu-')).sort()).toEqual(['menu-a', 'menu-b', 'menu-c'])
  })

  it('the progress, on the card whose clip runs and on no other', () => {
    expect(drawn(false)).not.toContain('progress')
    cleanup()
    expect(drawn(true).filter((p) => p.startsWith('progress'))).toEqual(['progress'])
  })
})
