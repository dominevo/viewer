import { describe, expect, it } from 'vitest'
import { isGatedOut, NO_INSETS, parseInsets } from '../overlay-view'
import { buildTileStacks } from '../tile-stack'
import { tileOverlaySchema } from '../embed-grid-config'
import type { PlaybackOverlayFrame } from '../../../../src/playback-overlay/playback-overlay-source'

const known: PlaybackOverlayFrame = {
  availability: 'known',
  boxes: [],
  occupancy: [],
  motion: false,
  motionRegions: [],
}

describe('parseInsets', () => {
  it('reads the four edges and refuses anything else as no inset', () => {
    expect(parseInsets({ top: 1, left: 2, right: 3, bottom: 4 })).toEqual({ top: 1, left: 2, right: 3, bottom: 4 })
    expect(parseInsets({ left: -5, right: Number.NaN, bottom: '9' })).toEqual(NO_INSETS)
    expect(parseInsets(null)).toEqual(NO_INSETS)
  })
})

describe('the safe area pushes the stack from each edge', () => {
  const at = (anchor: 'top-left' | 'bottom-right', insets?: Parameters<typeof parseInsets>[0]) =>
    buildTileStacks(tileOverlaySchema.parse({ cameraName: anchor }), {}, { insets: parseInsets(insets) })[0]?.style
  const px = (v: unknown): number => Number.parseFloat(String(v))

  it('adds left and bottom to the gutter, as the app stack did', () => {
    const free = at('bottom-right')
    const padded = at('bottom-right', { left: 44, right: 10, bottom: 34, top: 0 })
    expect(px(padded?.bottom)).toBe(px(free?.bottom) + 34)
    expect(px(padded?.right)).toBe(px(free?.right) + 10)
    expect(px(at('top-left', { left: 44, top: 0, right: 0, bottom: 0 })?.left)).toBe(px(at('top-left')?.left) + 44)
  })
})

describe('what the transport hides', () => {
  const live = { livePaused: false, playback: undefined }
  const held = { livePaused: true, playback: undefined }
  const recorded = { livePaused: false, playback: known }
  const unknownRange = { livePaused: false, playback: { availability: 'unknown' } as PlaybackOverlayFrame }

  it('a live stream draws everything', () => {
    for (const id of ['cameraName', 'doorbell', 'motionBadge', 'audioMeter', 'occupancy', 'viewers', 'virtual:a']) {
      expect(isGatedOut(id, live), id).toBe(false)
    }
  })

  it('a held live stream keeps the name, the stats and the device pill only', () => {
    for (const id of ['cameraName', 'stats', 'deviceInfo']) expect(isGatedOut(id, held), id).toBe(false)
    for (const id of ['doorbell', 'motionBadge', 'audioMeter', 'occupancy', 'viewers', 'virtual:a']) {
      expect(isGatedOut(id, held), id).toBe(true)
    }
  })

  it('recorded playback draws what the hub stored, and no live fact', () => {
    expect(isGatedOut('motionBadge', recorded)).toBe(false)
    expect(isGatedOut('occupancy', recorded)).toBe(false)
    expect(isGatedOut('audioMeter', recorded)).toBe(false)
    for (const id of ['doorbell', 'viewers', 'virtual:a']) expect(isGatedOut(id, recorded), id).toBe(true)
  })

  it('a range the hub no longer holds is unknown: no stored motion or occupancy is drawn', () => {
    for (const id of ['motionBadge', 'occupancy']) expect(isGatedOut(id, unknownRange), id).toBe(true)
    expect(isGatedOut('cameraName', unknownRange)).toBe(false)
  })

  it('the meter is never hidden in recorded playback: no level draws the dash (planning#1767)', () => {
    expect(isGatedOut('audioMeter', unknownRange)).toBe(false)
    expect(isGatedOut('audioMeter', recorded)).toBe(false)
  })
})
