/**
 * @vitest-environment jsdom
 *
 * The gallery's footer when the unconfirmed read failed: the failure is an
 * extra row ABOVE the normal tail, so "Load older" is still reachable, and its
 * Retry re-runs only the unconfirmed read.
 */
import React from 'react'
import { act, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../../../testing/mount.js'
import { setTestViewport } from '../../../../testing/viewport-control.js'
import type { EventsTrackRow } from '../../../../../shared/events/events-track-row.js'
import { EventsGallery, type EventsGalleryProps } from '../EventsGallery.js'
import { NO_TILE_DETAILS } from '../events-gallery-layout.js'

vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)

const NOW = Date.now()
const ROWS: readonly EventsTrackRow[] = [
  {
    trackId: 't1', deviceId: 1, cameraName: 'Cam', className: 'person', firstSeen: NOW - 5_000, lastSeen: NOW - 1_000,
    state: 'idle', active: false, zonesVisited: [], zoneNames: [], classes: ['person'], audioLabels: [], bestEventId: 'e1',
  },
]

const calls = { retry: 0, retryDiscarded: 0, loadOlder: 0, loadMoreDiscarded: 0 }
function props(over: Partial<EventsGalleryProps['feed']>): EventsGalleryProps {
  return {
    feed: {
      rows: ROWS, loading: false, loadingMore: false, error: null, discardedFailed: false, discardedMore: false,
      tail: 'ceiling', mode: 'feed', semanticLoading: false, iconIds: new Map(),
      loadMore() {}, loadOlder: () => void (calls.loadOlder += 1), refresh: async () => {},
      retry: () => void (calls.retry += 1),
      loadMoreDiscarded: () => void (calls.loadMoreDiscarded += 1),
      retryDiscarded: () => void (calls.retryDiscarded += 1),
      ...over,
    },
    density: 'medium', anchorMs: NOW, dayOffset: 0, filtered: false, showAdminFlags: false, canAssignFaces: false,
    labelMode: 'label', details: NO_TILE_DETAILS, onSelect() {},
  }
}

beforeEach(() => {
  Object.keys(calls).forEach((k) => { calls[k as keyof typeof calls] = 0 })
  act(() => setTestViewport({ width: 390, height: 844 }))
})
afterEach(cleanup)

describe('the gallery tail with a failed unconfirmed read', () => {
  it('keeps "Load older" next to the failure, and Retry re-runs only the unconfirmed read', async () => {
    const { container } = mountScreen(React.createElement(EventsGallery, props({ discardedFailed: true })))
    await waitFor(() => expect(container.querySelector('[data-testid="discarded-failed"]')).not.toBeNull())
    const older = Array.from(container.querySelectorAll('[role="button"]')).filter((n) => n.textContent === 'Load older' || n.textContent === 'Carica precedenti')
    expect(older.length).toBe(1)
    fireEvent.click(container.querySelector('[data-testid="discarded-failed"]') as Element)
    expect(calls.retryDiscarded).toBe(1)
    expect(calls.retry).toBe(0)
    expect(calls.loadOlder).toBe(0)
  })

  it('an exhausted confirmed tail with older unconfirmed rows offers them on request', async () => {
    const { container } = mountScreen(React.createElement(EventsGallery, props({ tail: 'exhausted', discardedMore: true })))
    await waitFor(() => expect(container.querySelector('[data-testid="discarded-load-older"]')).not.toBeNull())
    fireEvent.click(container.querySelector('[data-testid="discarded-load-older"]') as Element)
    expect(calls.loadMoreDiscarded).toBe(1)
  })
})
