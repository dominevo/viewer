import { describe, expect, it } from 'vitest'
import {
  boxSource,
  discardReasonText,
  drawnLayers,
  effectiveLayers,
  playbackBoxes,
  playbackRegions,
} from '../box-layers'
import { DEFAULT_TILE_LABELS } from '../tile-labels'
import { tileOverlaySchema } from '../embed-grid-config'
import type { PlaybackOverlayFrame } from '../../../../src/playback-overlay/playback-overlay-source'

const known: PlaybackOverlayFrame = {
  availability: 'known',
  boxes: [{ label: 'person', score: 0.9, x1: 0.1, y1: 0.1, x2: 0.4, y2: 0.6 }],
  occupancy: [],
  motion: true,
  audioDbfs: null,
  motionRegions: [{ x: 0.2, y: 0.2, w: 0.1, h: 0.1, pixelCount: 40 }],
}
const unknown: PlaybackOverlayFrame = { availability: 'unknown' }

describe('which layers a picture draws', () => {
  it('the single view and a tile given the same config resolve the same layers', () => {
    const wire = tileOverlaySchema.parse({ layers: ['discarded', 'objects', 'motion', 'nonsense'] })
    const single = effectiveLayers(wire.layers, {})
    const tile = effectiveLayers(wire.layers, { showBoxes: false, showMotion: false })
    expect(single).toEqual(['motion', 'objects', 'discarded'])
    expect(tile).toEqual(single)
  })

  it('a camera that names no layers falls back to the wall switches', () => {
    expect(effectiveLayers(undefined, { showBoxes: true, showMotion: true })).toEqual(['motion', 'objects'])
    expect(effectiveLayers(undefined, {})).toEqual([])
  })

  it('a configured empty set wins over the wall switches', () => {
    expect(effectiveLayers([], { showBoxes: true })).toEqual([])
  })
})

describe('where the boxes come from', () => {
  it('live while playing, nothing while the live edge is held', () => {
    expect(boxSource(undefined, false)).toBe('live')
    expect(boxSource(undefined, true)).toBe('none')
  })

  it('recorded playback with a known range draws the stored frame', () => {
    expect(boxSource(known, false)).toBe('playback')
    expect(boxSource(known, true)).toBe('playback')
  })

  it('unknown coverage draws nothing, never an empty scene', () => {
    expect(boxSource(unknown, false)).toBe('none')
    expect(drawnLayers(['motion', 'objects'], 'none')).toEqual([])
    expect(playbackBoxes(unknown)).toEqual([])
    expect(playbackRegions(unknown)).toEqual([])
  })

  it('playback has no parked set and no discarded ghosts', () => {
    expect(drawnLayers(['motion', 'objects', 'stationary', 'discarded'], 'playback')).toEqual(['motion', 'objects'])
    expect(drawnLayers(['motion', 'objects', 'stationary', 'discarded'], 'live')).toHaveLength(4)
  })

  it('a stored region reads as one the detector kept', () => {
    expect(playbackRegions(known).map((r) => r.filtered)).toEqual([true])
  })
})

describe('the words for a dropped box', () => {
  it('a known code reads as its injected label', () => {
    const labels = { ...DEFAULT_TILE_LABELS, reasonThreshold: 'T', reasonFullFrame: 'F', reasonNms: 'N', reasonClassFilter: 'C', reasonZoneGate: 'Z' }
    const cases: readonly [string, string][] = [
      ['below-threshold', 'T'],
      ['confidence', 'T'],
      ['full-frame-guard', 'F'],
      ['nms', 'N'],
      ['class-filter', 'C'],
      ['zone-gate', 'Z'],
    ]
    for (const [code, word] of cases) expect(discardReasonText(code, labels)).toBe(word)
  })

  it('an unknown code is shown as it came', () => {
    expect(discardReasonText('something-new', DEFAULT_TILE_LABELS)).toBe('something-new')
  })
})
