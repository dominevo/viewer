import { describe, expect, it } from 'vitest'
import {
  TRACK_CLIP_END_TOLERANCE_MS,
  TRACK_CLIP_MIN_SPAN_MS,
  TRACK_CLIP_PAD_MS,
  clampToClipWindow,
  resolveClipPlayback,
  stepClipLoop,
  trackClipWindow,
} from '../track-clip-window.js'

const T0 = 1_000_000
const T1 = 1_030_000
const WIN = trackClipWindow(T0, T1)

describe('trackClipWindow', () => {
  it('pads five seconds on each side', () => {
    expect(TRACK_CLIP_PAD_MS).toBe(5_000)
    expect(WIN).toEqual({ startMs: T0 - 5_000, endMs: T1 + 5_000 })
  })

  it('treats an end before the start as a single instant', () => {
    expect(trackClipWindow(T0, T0 - 9_000)).toEqual({ startMs: T0 - 5_000, endMs: T0 + 5_000 })
  })
})

describe('resolveClipPlayback — coverage gate', () => {
  it('hides the tile while no read has answered', () => {
    expect(resolveClipPlayback(WIN, undefined)).toBeNull()
  })

  it('hides the tile when the coverage is empty', () => {
    expect(resolveClipPlayback(WIN, [])).toBeNull()
  })

  it('hides the tile when the footage is elsewhere', () => {
    expect(resolveClipPlayback(WIN, [{ startMs: T1 + 60_000, endMs: T1 + 120_000 }])).toBeNull()
    expect(resolveClipPlayback(WIN, [{ startMs: 0, endMs: WIN.startMs }])).toBeNull()
  })

  it('plays the whole window when it is fully covered', () => {
    expect(resolveClipPlayback(WIN, [{ startMs: 0, endMs: T1 + 999_999 }])).toEqual(WIN)
  })

  it('offers a partly covered window, clamped to the footage', () => {
    // recording began 10 s after the padded start
    const out = resolveClipPlayback(WIN, [{ startMs: WIN.startMs + 10_000, endMs: WIN.endMs + 5_000 }])
    expect(out).toEqual({ startMs: WIN.startMs + 10_000, endMs: WIN.endMs })
    // recording stopped mid-window
    const tail = resolveClipPlayback(WIN, [{ startMs: 0, endMs: T0 + 3_000 }])
    expect(tail).toEqual({ startMs: WIN.startMs, endMs: T0 + 3_000 })
  })

  it('takes the hull of several overlapping ranges', () => {
    const out = resolveClipPlayback(WIN, [
      { startMs: WIN.startMs + 1_000, endMs: WIN.startMs + 5_000 },
      { startMs: WIN.endMs - 5_000, endMs: WIN.endMs + 1_000 },
    ])
    expect(out).toEqual({ startMs: WIN.startMs + 1_000, endMs: WIN.endMs })
  })

  it('hides the tile for a sliver shorter than the minimum span', () => {
    const sliver = [{ startMs: WIN.endMs - (TRACK_CLIP_MIN_SPAN_MS - 1), endMs: WIN.endMs + 50_000 }]
    expect(resolveClipPlayback(WIN, sliver)).toBeNull()
  })
})

describe('clampToClipWindow', () => {
  it('pins seeks inside the window', () => {
    expect(clampToClipWindow(WIN.startMs - 1, WIN)).toBe(WIN.startMs)
    expect(clampToClipWindow(WIN.endMs + 1, WIN)).toBe(WIN.endMs)
    expect(clampToClipWindow(T0, WIN)).toBe(T0)
  })
})

describe('stepClipLoop', () => {
  it('does nothing without a playhead or while inside', () => {
    expect(stepClipLoop('armed', null, WIN)).toEqual({ seekTo: null, arm: 'armed' })
    expect(stepClipLoop('armed', T0, WIN)).toEqual({ seekTo: null, arm: 'armed' })
  })

  it('tolerates the send cursor running slightly past the end', () => {
    const near = WIN.endMs + TRACK_CLIP_END_TOLERANCE_MS - 1
    expect(stepClipLoop('armed', near, WIN).seekTo).toBeNull()
  })

  it('seeks to the start once when the end is crossed', () => {
    const past = WIN.endMs + TRACK_CLIP_END_TOLERANCE_MS
    const first = stepClipLoop('armed', past, WIN)
    expect(first).toEqual({ seekTo: WIN.startMs, arm: 'fired' })
    // further reports before the seek lands must not dial again
    expect(stepClipLoop(first.arm, past + 500, WIN)).toEqual({ seekTo: null, arm: 'fired' })
  })

  it('re-arms when a report is back inside, so the next iteration loops', () => {
    const back = stepClipLoop('fired', WIN.startMs + 100, WIN)
    expect(back.arm).toBe('armed')
    expect(stepClipLoop(back.arm, WIN.endMs + 1_000, WIN).seekTo).toBe(WIN.startMs)
  })

  it('pulls a playhead that landed before the window forward', () => {
    expect(stepClipLoop('armed', WIN.startMs - 5_000, WIN).seekTo).toBe(WIN.startMs)
  })
})
