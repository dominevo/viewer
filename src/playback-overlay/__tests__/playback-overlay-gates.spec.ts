import { describe, it, expect } from 'vitest'
import { resolvePlaybackGates } from '../playback-overlay-source'

describe('which source an overlay draws from', () => {
  it('live edge, playing: the live feeds', () => {
    const g = resolvePlaybackGates({ isLive: true, paused: false, availability: 'unknown' })
    expect(g).toEqual({ liveOverlays: true, fromPlayback: false, border: true })
  })
  it('live edge, paused on a poster: nothing', () => {
    const g = resolvePlaybackGates({ isLive: true, paused: true, availability: 'known' })
    expect(g).toEqual({ liveOverlays: false, fromPlayback: false, border: false })
  })
  it('recorded, range known: the border', () => {
    const g = resolvePlaybackGates({ isLive: false, paused: false, availability: 'known' })
    expect(g).toEqual({ liveOverlays: false, fromPlayback: true, border: true })
  })
  it('recorded, range unknown: every overlay hidden', () => {
    const g = resolvePlaybackGates({ isLive: false, paused: false, availability: 'unknown' })
    expect(g).toEqual({ liveOverlays: false, fromPlayback: false, border: false })
  })
})
