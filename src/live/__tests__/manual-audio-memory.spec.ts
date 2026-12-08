import { describe, expect, it } from 'vitest'
import { massAudioWrites, singleAudioWrites } from '../manual-audio-memory.js'

describe('manual audio memory writes', () => {
  it('a single toggle writes only that camera, with the flipped state', () => {
    expect(singleAudioWrites(7, false)).toEqual([{ id: 7, on: true }])
    expect(singleAudioWrites(7, true)).toEqual([{ id: 7, on: false }])
  })

  it('mass toggle off writes false for EVERY visible camera', () => {
    expect(massAudioWrites(true, [1, 2, 3])).toEqual([
      { id: 1, on: false },
      { id: 2, on: false },
      { id: 3, on: false },
    ])
  })

  it('mass toggle on writes true for every visible camera', () => {
    expect(massAudioWrites(false, [1, 2])).toEqual([
      { id: 1, on: true },
      { id: 2, on: true },
    ])
  })

  it('no visible cameras, no writes', () => {
    expect(massAudioWrites(false, [])).toEqual([])
  })
})
