import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolvePlaybackGates } from '../playback-overlay-source'

describe('which source an overlay draws from', () => {
  it('live edge, playing: the live feeds', () => {
    const g = resolvePlaybackGates({ isLive: true, paused: false, availability: 'unknown' })
    expect(g).toEqual({ liveOverlays: true, fromPlayback: false, boxes: true, border: true })
  })
  it('live edge, paused on a poster: nothing', () => {
    const g = resolvePlaybackGates({ isLive: true, paused: true, availability: 'known' })
    expect(g).toEqual({ liveOverlays: false, fromPlayback: false, boxes: false, border: false })
  })
  it('recorded, range known: stored boxes and border', () => {
    const g = resolvePlaybackGates({ isLive: false, paused: false, availability: 'known' })
    expect(g).toEqual({ liveOverlays: false, fromPlayback: true, boxes: true, border: true })
  })
  it('recorded, range unknown: every overlay hidden', () => {
    const g = resolvePlaybackGates({ isLive: false, paused: false, availability: 'unknown' })
    expect(g).toEqual({ liveOverlays: false, fromPlayback: false, boxes: false, border: false })
  })
})

describe('the screen keeps the layers it has no stored data for live-only', () => {
  const screen = readFileSync(join(__dirname, '../../screens/CameraDetailScreen.tsx'), 'utf8')
  it('parked and discarded stay behind the live gate; the regions also draw from the stored episodes', () => {
    expect(screen).toMatch(/motionRegionsOn && \(liveOverlaysVisible \|\| playbackOverlaysVisible\)/)
    expect(screen).toMatch(/stationaryBoxesOn && liveOverlaysVisible/)
    expect(screen).toMatch(/discardedBoxesOn && liveOverlaysVisible/)
  })
})
