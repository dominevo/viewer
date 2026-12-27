/**
 * @vitest-environment jsdom
 *
 * The clip stage is mounted with its camera page, clip or no clip: it counts as a picture on screen, which the
 * background check of the apps reads, only while a clip is shown (planning#909).
 */
import { cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { isPersonBusy } from '../../../../activity/busy-work.js'
import type { ClipStage } from '../../../../clips/clip-stage.js'
import type { ClipPlaybackState } from '../../../../clips/use-clip-playback.js'
import { mountScreen } from '../../../../testing/mount.js'
import { ClipStageView } from '../ClipStageView.js'

vi.mock('../../../../connection/ConnectionProvider.js', async () => (await import('../../../../testing/connection-stub.js')).connectionStubModule())

const clip: ClipStage = { kind: 'clip', clipId: 'c1', deviceId: 1, profile: null, loop: false, loopReason: 'closed', startMs: 0, endMs: 1_000, inProgress: false }

const stage = (now: ClipStage, playback: ClipPlaybackState): React.ReactElement =>
  React.createElement(ClipStageView, { stage: now, playback, onPrev: null, onNext: null, onClose: () => undefined })

afterEach(cleanup)

describe('the clip stage as work under way', () => {
  it('is none while no clip is shown', () => {
    mountScreen(stage({ kind: 'session' }, { kind: 'idle' }), { hub: {} })
    expect(isPersonBusy()).toBe(false)
  })
  it('is a picture on screen while one is, and none after it', () => {
    const ready: ClipPlaybackState = { kind: 'ready', clipId: 'c1', playback: { playbackUrl: '/clip.mp4', format: 'mp4', mismatch: null } }
    const view = mountScreen(stage(clip, ready), { hub: {} })
    expect(isPersonBusy()).toBe(true)
    view.unmount()
    expect(isPersonBusy()).toBe(false)
  })
})
