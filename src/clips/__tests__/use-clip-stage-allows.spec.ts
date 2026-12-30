/**
 * @vitest-environment jsdom
 *
 * planning#1368 — over the hub's own live connection the CLIP says what it allows, and how fast it plays. That is said
 * of the file on the frame, so it goes before what the hub says of the camera's clips in general; a field that is not
 * said leaves that as it is.
 */
import { act, renderHook } from '@testing-library/react'
import { CLIP_PLAYBACK_OPTIONS } from '@dominevo/types'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Clip } from '../clip-model.js'
import {
  clipRateChoices,
  clipRateMenuShown,
  LEGACY_CONTROLS,
  LEGACY_CONTROLS_VIEW,
  resolveClipControls,
  type ClipControlsView,
} from '../clip-controls.js'
import { useClipStage, type ClipStagePorts, type UseClipStage } from '../use-clip-stage.js'

vi.mock('../use-clip-playback.js', () => ({
  useClipPlayback: () => ({ state: { kind: 'idle' }, refuse: () => {}, close: () => {} }),
}))
let ofCamera: ClipControlsView = LEGACY_CONTROLS_VIEW
vi.mock('../use-clip-playback-options.js', () => ({ useClipPlaybackOptions: (): ClipControlsView => ofCamera }))

const clip = (clipId: string): Clip => ({
  clipId,
  deviceId: 7,
  startMs: 1_000,
  endMs: 31_000,
  sourceId: 'native:recorder:onboard',
  kind: 'motion',
  playback: { kind: 'native', deviceId: 7, clipId },
})
/** What a real camera said. Its length is not known either. */
const REAL = { type: 'clipAllows', clipId: 'file-1', seekBack: true, rates: [0.25, 0.5, 1] } as const

let ports: ClipStagePorts
const playClip = vi.fn(() => true)
const scrubCommit = vi.fn()
function stage(): { readonly now: () => UseClipStage } {
  const { result } = renderHook(() => useClipStage(ports, true))
  act(() => result.current.open(clip('file-1'), 'recorder'))
  return { now: () => result.current }
}

beforeEach(() => {
  ofCamera = resolveClipControls('present', CLIP_PLAYBACK_OPTIONS.realtimeStream)
  playClip.mockClear()
  scrubCommit.mockClear()
  ports = { playClip, noteAsserted: () => {}, scrubStart: () => {}, scrubTo: () => {}, scrubCommit }
})

it('nothing said: the controls of the camera, as before', () => {
  const { now } = stage()
  expect(now().controls).toBe(ofCamera)
  expect([now().rate, now().canLoop]).toEqual([null, true])
})

it('a clip that can be sent back takes a jump anywhere, and offers its own speeds', () => {
  const { now } = stage()
  act(() => now().reportPosition(20_000))
  act(() => now().reportAllows(REAL))
  expect(now().controls).toEqual({
    presence: 'present',
    controls: { seek: 'free', scrub: true, stepBack: ofCamera.controls.stepBack, rates: [0.25, 0.5, 1] },
  })
  expect(clipRateChoices(now().controls)).toEqual([0.25, 0.5, 1])
  act(() => {
    now().seek.onSeekBegin()
  })
  act(() => now().seek.onSeekCommit(5_000))
  expect(scrubCommit).toHaveBeenCalledWith(5_000, expect.any(String))
})

it('one that cannot is dragged forward only, and is not played again by itself', () => {
  const { now } = stage()
  act(() => now().reportPosition(20_000))
  act(() => now().reportAllows({ ...REAL, seekBack: false }))
  expect(now().controls.controls).toMatchObject({ seek: 'forward', scrub: true })
  expect(now().canLoop).toBe(false)
  playClip.mockClear()
  act(() => now().reportPlayerState('ended'))
  expect(playClip).not.toHaveBeenCalled()
})

it('one speed is no choice', () => {
  const { now } = stage()
  act(() => now().reportAllows({ type: 'clipAllows', clipId: 'file-1', rates: [1] }))
  expect(clipRateMenuShown(now().controls)).toBe(false)
  expect(now().controls.controls.seek).toBe(ofCamera.controls.seek)
})

it('goes before what the camera has not answered yet', () => {
  ofCamera = { presence: 'pending', controls: LEGACY_CONTROLS }
  const { now } = stage()
  act(() => now().reportAllows(REAL))
  expect(clipRateChoices(now().controls)).toEqual([0.25, 0.5, 1])
  expect(now().controls.controls.stepBack).toBe(true)
})

it('the speed is the one the clip has, until a person chooses another', () => {
  const { now } = stage()
  act(() => now().reportRate({ type: 'clipRate', clipId: 'file-1', rate: 1 }))
  expect(now().rate).toBe(1)
  act(() => now().chooseRate())
  expect(now().rate).toBeNull()
})

it('all of it is of one clip: the next one, the same one again, and none have nothing of it', () => {
  const { now } = stage()
  const said = (): void => {
    act(() => {
      now().reportAllows(REAL)
      now().reportRate({ type: 'clipRate', clipId: 'file-1', rate: 0.5 })
    })
  }
  const isGone = (): void => {
    expect([now().rate, now().controls]).toEqual([null, ofCamera])
  }
  said()
  act(() => now().open(clip('file-2'), 'recorder'))
  isGone()
  said()
  isGone()
  act(() => now().open(clip('file-1'), 'recorder'))
  isGone()
  said()
  expect(now().rate).toBe(0.5)
  act(() => now().close())
  isGone()
})
