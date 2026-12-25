/**
 * @vitest-environment jsdom
 *
 * The detail of an unconfirmed (discarded) detection: a reason block, labels
 * for an admin only, the hub's answer as the state, and none of the sections
 * or actions that cannot work on a detection that has only a key frame.
 */
import { CommandOutcomeUnknownError } from '@dominevo/sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../../../testing/mount.js'
import { hubCalls, resetHubStub } from '../../../../testing/hub-stub.js'
import { TrackDetailView, TRACK_DETAIL_DOWNLOAD_TEST_ID } from '../TrackDetailView.js'
import type { TrackSummary } from '../../../../data/track-events.js'
import type { DiscardView } from '../../../../../shared/events/events-discard.js'

vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)

beforeEach(resetHubStub)
afterEach(cleanup)

const DEVICE_ID = 101
const TRACK_ID = 'trk-discarded-1'

function track(discard: DiscardView | undefined): TrackSummary {
  return {
    trackId: TRACK_ID,
    deviceId: DEVICE_ID,
    cameraName: 'Kitchen',
    className: 'person',
    firstSeen: 1_787_000_001_000,
    lastSeen: 1_787_000_002_000,
    state: 'closed',
    active: false,
    zonesVisited: [],
    zoneNames: [],
    audioLabels: [],
    bestEventId: 'evt-1',
    ...(discard !== undefined ? { discard } : {}),
  }
}

const DISCARD: DiscardView = {
  reason: 'scored-below-threshold',
  bestScore: 0.52,
  appliedMinConfidence: 0.6,
  notified: false,
  collapsedCount: 1,
}

function hub(isAdmin: boolean, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    'auth.me': { id: 'u1', username: 'someone', isAdmin },
    'deviceManager.listAll': [{ id: DEVICE_ID, name: 'Kitchen', type: 'Camera', isCamera: true, online: true, features: [] }],
    'pipelineAnalytics.listTrackMedia': [],
    'pipelineAnalytics.listDiscardedTrackMedia': [],
    ...extra,
  }
}

function mount(t: TrackSummary, h: Record<string, unknown>): HTMLElement {
  return mountScreen(React.createElement(TrackDetailView, { track: t, onSeek: () => undefined }), { hub: h }).container
}

const byId = (c: HTMLElement, id: string): HTMLElement | null => c.querySelector(`[data-testid="${id}"]`)
const called = (path: string): number => hubCalls().filter((c) => c.path === path).length

describe('detail of an unconfirmed detection', () => {
  it('shows the reason block with the numbers, reads discarded media, not track media', async () => {
    const c = mount(track(DISCARD), hub(false))
    await waitFor(() => expect(byId(c, 'discard-reason')).not.toBeNull())
    expect(c.textContent).toContain('52')
    expect(c.textContent).toContain('60')
    await waitFor(() => expect(called('pipelineAnalytics.listDiscardedTrackMedia')).toBe(1))
    expect(called('pipelineAnalytics.listTrackMedia')).toBe(0)
  })

  it('outlines the picture with a dashed class-coloured border, only when unconfirmed', async () => {
    const c = mount(track(DISCARD), hub(false))
    await waitFor(() => expect(byId(c, 'unconfirmed-hero-outline')).not.toBeNull())
    cleanup()
    const plain = mount(track(undefined), hub(false))
    await waitFor(() => expect(byId(plain, TRACK_DETAIL_DOWNLOAD_TEST_ID)).not.toBeNull())
    expect(byId(plain, 'unconfirmed-hero-outline')).toBeNull()
  })

  it('hides every action that cannot work, keeps "Go to this moment"', async () => {
    const c = mount(track(DISCARD), hub(true))
    await waitFor(() => expect(byId(c, 'discard-reason')).not.toBeNull())
    expect(byId(c, TRACK_DETAIL_DOWNLOAD_TEST_ID)).toBeNull()
    expect(c.querySelector('[role="switch"]')).toBeNull() // flag buttons
    expect(c.textContent).toContain('Go to this moment')
    expect(called('pipelineAnalytics.getTrackFace')).toBe(0)
  })

  it('a confirmed track gets none of it', async () => {
    const c = mount(track(undefined), hub(true))
    await waitFor(() => expect(byId(c, TRACK_DETAIL_DOWNLOAD_TEST_ID)).not.toBeNull())
    expect(byId(c, 'discard-reason')).toBeNull()
    expect(called('pipelineAnalytics.listDiscardedTrackMedia')).toBe(0)
  })

  it('labels are not rendered for a non-admin', async () => {
    const c = mount(track(DISCARD), hub(false))
    await waitFor(() => expect(byId(c, 'discard-reason')).not.toBeNull())
    expect(byId(c, 'discard-label-was-real')).toBeNull()
    expect(byId(c, 'discard-label-correct-discard')).toBeNull()
  })

  it('an unknown reason code gets the neutral wording and no invented numbers', async () => {
    const c = mount(
      track({ reason: 'something-new', notified: false, collapsedCount: 1 }),
      hub(false),
    )
    await waitFor(() => expect(c.textContent).toContain('Discarded before it could be confirmed'))
    expect(c.textContent).not.toContain('needed')
  })

  it('an admin label shows the hub answer, and pressing it again clears with null', async () => {
    let stored: 'was-real' | null = null
    const write = vi.fn((input: unknown) => {
      const { label } = input as { label: 'was-real' | null }
      stored = label
      return { ...track({ ...DISCARD, ...(stored !== null ? { label: stored } : {}) }), discard: { ...DISCARD, ...(stored !== null ? { label: stored } : {}) } }
    })
    const c = mount(track(DISCARD), hub(true, { 'pipelineAnalytics.labelDiscardedTrack': write }))
    const btn = await waitFor(() => {
      const el = byId(c, 'discard-label-was-real')
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    fireEvent.click(btn)
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1))
    expect(write.mock.calls[0]?.[0]).toMatchObject({ deviceId: DEVICE_ID, trackId: TRACK_ID, label: 'was-real' })
    await waitFor(() => expect(byId(c, 'discard-label-was-real')?.getAttribute('aria-checked')).toBe('true'))
    fireEvent.click(byId(c, 'discard-label-was-real') as HTMLElement)
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2))
    expect(write.mock.calls[1]?.[0]).toMatchObject({ label: null })
    await waitFor(() => expect(byId(c, 'discard-label-was-real')?.getAttribute('aria-checked')).not.toBe('true'))
  })

  it('shows what the hub answered, not what was tapped', async () => {
    const write = vi.fn(() => ({ discard: { ...DISCARD, label: 'correct-discard' } }))
    const c = mount(track(DISCARD), hub(true, { 'pipelineAnalytics.labelDiscardedTrack': write }))
    const btn = await waitFor(() => {
      const el = byId(c, 'discard-label-was-real')
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    fireEvent.click(btn)
    await waitFor(() => expect(byId(c, 'discard-label-correct-discard')?.getAttribute('aria-checked')).toBe('true'))
    expect(byId(c, 'discard-label-was-real')?.getAttribute('aria-checked')).not.toBe('true')
  })

  it('a failed label write shows the error and does not light the button', async () => {
    const write = vi.fn(() => { throw new Error('refused') })
    const c = mount(track(DISCARD), hub(true, { 'pipelineAnalytics.labelDiscardedTrack': write }))
    const btn = await waitFor(() => {
      const el = byId(c, 'discard-label-correct-discard')
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    fireEvent.click(btn)
    await waitFor(() => expect(byId(c, 'discard-label-failed')).not.toBeNull())
    expect(byId(c, 'discard-label-correct-discard')?.getAttribute('aria-checked')).not.toBe('true')
  })

  it('a label write with no answer says that, not that it was not saved', async () => {
    const write = vi.fn(() => { throw new CommandOutcomeUnknownError() })
    const c = mount(track(DISCARD), hub(true, { 'pipelineAnalytics.labelDiscardedTrack': write }))
    const btn = await waitFor(() => {
      const el = byId(c, 'discard-label-correct-discard')
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    fireEvent.click(btn)
    await waitFor(() => expect(byId(c, 'discard-label-failed')?.textContent).toBe('Connection lost: it is not known whether the command was carried out. Check before trying again.'))
  })
})
