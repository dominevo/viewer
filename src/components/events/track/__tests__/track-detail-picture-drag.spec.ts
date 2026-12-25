/**
 * @vitest-environment jsdom
 *
 * The large picture of a track pans with the mouse once zoomed (planning#1577): a browser drags an `img` away as a
 * file, and cancels the pan, unless the picture says it is not draggable.
 */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, waitFor } from '@testing-library/react'

interface SeenImage {
  readonly source?: { readonly uri?: string }
  readonly draggable?: boolean
}
const seen = vi.hoisted(() => ({ zoomed: [] as unknown[] }))

vi.mock('../../../camera/theater/detail/ZoomableImage.js', () => ({
  ZoomableImage: ({ children }: { readonly children: React.ReactNode }) => {
    React.Children.forEach(children, (child) => {
      if (React.isValidElement(child)) seen.zoomed.push(child.props)
    })
    return null
  },
}))
vi.mock('../../../../connection/ConnectionProvider.js', async () => (await import('../../../../testing/connection-stub.js')).connectionStubModule())

import { deliverLayout } from '../../../../testing/layout-control.js'
import { mountScreen } from '../../../../testing/mount.js'
import type { TrackSummary } from '../../../../data/track-events.js'
import { TrackDetailView } from '../TrackDetailView.js'

const TRACK: TrackSummary = {
  trackId: 'track-1',
  deviceId: 102,
  cameraName: 'Front door',
  className: 'vehicle',
  firstSeen: 1_787_000_001_000,
  lastSeen: 1_787_000_005_000,
  state: 'closed',
  active: false,
  zonesVisited: [],
  zoneNames: [],
  audioLabels: [],
  bestEventId: 'evt-best',
}
const MEDIA = [{ mediaId: 2, url: '/addon/pipeline-analytics/event-media/m/2', kind: 'keyFrame', sizeBytes: 411_002, timestamp: 1_787_000_002_000 }]

afterEach(cleanup)

describe('the large picture of a track', () => {
  it('is not draggable, so the browser leaves the drag to the pan', async () => {
    const { container } = mountScreen(React.createElement(TrackDetailView, { track: TRACK }), {
      hub: { 'auth.me': { id: 'u1', username: 'admin', isAdmin: true }, 'pipelineAnalytics.listTrackMedia': MEDIA },
    })
    const picture = await waitFor(() => {
      deliverLayout(container, { width: 390, height: 300 })
      const found = (seen.zoomed as readonly SeenImage[]).findLast((props) => props.source?.uri?.includes('m/2') === true)
      if (found === undefined) throw new Error('the large picture is not drawn')
      return found
    })
    expect(picture.draggable).toBe(false)
  })
})
