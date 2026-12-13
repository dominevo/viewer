// @vitest-environment jsdom
import React from 'react'
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountScreen } from '../../../../testing/mount.js'
import { ClusterCard, type ClusterCardThumbArgs } from '../ClusterCard.js'
import type { ObjectEvent, PositionedCluster } from '../event-cluster.js'

vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule())

afterEach(cleanup)

const EVENT: ObjectEvent = { id: 'e1', deviceId: 5, timestamp: 1_000, className: 'person' }
const CLUSTER: PositionedCluster = {
  id: 'c1',
  events: [EVENT],
  carouselEvents: [EVENT],
  representative: EVENT,
  anchorEvent: EVENT,
  anchorMs: 1_000,
  importantEvent: EVENT,
  classes: ['person'],
  labels: [],
  startMs: 1_000,
  endMs: 1_000,
  topPx: 0,
  heightPx: 120,
}

describe('ClusterCard custom thumbnail and caption', () => {
  it('draws the supplied picture and caption in place of the camera defaults', () => {
    const seen: ClusterCardThumbArgs[] = []
    mountScreen(
      React.createElement(ClusterCard, {
        cluster: CLUSTER,
        width: 320,
        onPress: () => undefined,
        renderThumb: (args: ClusterCardThumbArgs) => {
          seen.push(args)
          return React.createElement('div', { 'data-testid': 'custom-thumb' })
        },
        captionFor: (event: ObjectEvent) => `entry ${event.id}`,
      }),
      {},
    )
    expect(document.body.querySelector('[data-testid="custom-thumb"]')).not.toBeNull()
    expect(document.body.textContent).toContain('entry e1')
    expect(seen[0]?.event.id).toBe('e1')
    expect(seen[0]?.width).toBeGreaterThan(0)
    expect(seen[0]?.height).toBeGreaterThan(0)
  })

  it('keeps today\'s caption when none is supplied', () => {
    mountScreen(
      React.createElement(ClusterCard, { cluster: CLUSTER, width: 320, onPress: () => undefined }),
      {},
    )
    expect(document.body.textContent?.toLowerCase()).toContain('person')
    expect(document.body.textContent).not.toContain('entry e1')
  })
})
