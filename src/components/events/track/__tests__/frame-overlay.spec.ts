import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { emphasiseZones, frameImageRect, hostsFrameOverlay } from '../frame-overlay.js'
import { bboxToScreen } from '../../../camera/theater/detail/cluster-detail.js'

describe('hostsFrameOverlay — zones live on the whole frame, never on a crop', () => {
  it('accepts the clean full frames', () => {
    expect(hostsFrameOverlay('keyFrame')).toBe(true)
    expect(hostsFrameOverlay('frame')).toBe(true)
  })

  it('refuses every crop, the burned cadence frames and the unknown', () => {
    for (const kind of ['bestShot', 'objectCrop', 'face', 'plate', 'frameBoxed', 'firstFrame', 'lastFrame', 'snapshot', 'other'] as const) {
      expect(hostsFrameOverlay(kind)).toBe(false)
    }
    expect(hostsFrameOverlay(null)).toBe(false)
  })
})

describe('frameImageRect — the rect a contain-fitted frame occupies', () => {
  it('letterboxes a 16:9 frame in a taller box, centred', () => {
    const r = frameImageRect({ width: 1920, height: 1080 }, { width: 390, height: 300 })
    expect(r).toEqual({ left: 0, top: (300 - 390 * (1080 / 1920)) / 2, width: 390, height: 390 * (1080 / 1920) })
  })

  it('pillarboxes a portrait frame in a wide box', () => {
    const r = frameImageRect({ width: 1000, height: 2000 }, { width: 400, height: 200 })
    expect(r).toEqual({ left: 150, top: 0, width: 100, height: 200 })
  })

  it('is null until the image size is known — never guessed', () => {
    expect(frameImageRect(null, { width: 390, height: 220 })).toBeNull()
    expect(frameImageRect({ width: 0, height: 0 }, { width: 390, height: 220 })).toBeNull()
  })

  it('puts the best detection box where the zone geometry puts the same point', () => {
    const rect = frameImageRect({ width: 1920, height: 1080 }, { width: 390, height: 300 })
    if (rect === null) throw new Error('no rect')
    // A box covering the left half of the frame lands on the left half of the
    // image rect — the same rect the 0..1 zone points are scaled by.
    const box = bboxToScreen({ x: 0, y: 0, w: 960, h: 1080 }, 1920, 1080, rect)
    expect(box.left).toBe(rect.left)
    expect(box.width).toBeCloseTo(rect.width / 2, 6)
    expect(box.top).toBe(rect.top)
    expect(box.height).toBeCloseTo(rect.height, 6)
  })
})

describe('emphasiseZones', () => {
  const zones = [
    { id: 'a', name: 'Driveway', points: [] },
    { id: 'b', name: 'Porch', points: [] },
  ]

  it('highlights the visited zones and dims the rest', () => {
    const out = emphasiseZones(zones, ['a'], ['Driveway'])
    expect(out.map((z) => z.emphasis)).toEqual(['visited', 'dimmed'])
  })

  it('leaves every zone plain when the track visited none', () => {
    expect(emphasiseZones(zones, [], []).map((z) => z.emphasis)).toEqual(['normal', 'normal'])
  })
})

describe('wiring', () => {
  const detail = readFileSync(new URL('../TrackDetailView.tsx', import.meta.url), 'utf8')

  it('the overlay is gated on the frame kind and off the path view', () => {
    expect(detail).toContain('!pathSelected && hostsFrameOverlay(')
    expect(detail).toContain('{frameOverlayOn ? (')
  })

  it('reuses the stream zone layer and the box overlay, not a second renderer', () => {
    const overlay = readFileSync(new URL('../TrackFrameOverlay.tsx', import.meta.url), 'utf8')
    expect(overlay).toContain('<ZoneOverlayLayer')
    expect(overlay).toContain('<BoundingBoxOverlay')
  })
})
