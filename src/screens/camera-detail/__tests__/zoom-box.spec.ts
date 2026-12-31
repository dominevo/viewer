import { describe, expect, it } from 'vitest'
import { growBoxHeight } from '../../../live/zoom-render.js'
import {
  zoomBoxHeight,
  zoomBoxMinHeight,
  zoomBoxRestHeight,
  type ZoomBoxParams,
} from '../zoom-box.js'

const base: ZoomBoxParams = {
  fill: false,
  winHeight: 800,
  isWideDetail: false,
  wideStreamH: 300,
  pinchExpandsHeight: true,
  defaultHeight: 220,
  maxHeight: 520,
  growScale: 2.5,
}

describe('zoomBoxHeight', () => {
  it('fill wins, then wide, then the fixed box', () => {
    expect(zoomBoxHeight(2, { ...base, fill: true, isWideDetail: true })).toBe(800)
    expect(zoomBoxHeight(2, { ...base, isWideDetail: true })).toBe(300)
    expect(zoomBoxHeight(2, { ...base, pinchExpandsHeight: false })).toBe(220)
  })

  it('grows with the live scale exactly as the grow rule says', () => {
    for (const s of [1, 1.7, 2.5, 4]) {
      expect(zoomBoxHeight(s, base)).toBe(growBoxHeight(s, { rest: 220, max: 520, growScale: 2.5 }))
    }
  })
})

/** What the box is: React states the height, the animated style a `minHeight` over it (CSS / Yoga rule). */
const laidOut = (rest: number, minHeight: number): number => Math.max(rest, minHeight)

describe('the box height is stated by React, the pinch only lifts it (planning#1787)', () => {
  const portrait: ZoomBoxParams = { ...base, winHeight: 932, defaultHeight: 242, maxHeight: 466 }
  const landscape: ZoomBoxParams = { ...portrait, fill: true, winHeight: 430 }

  it('rest height is the layout own: window in fill, rail box when wide, 16:9 when stacked', () => {
    expect(zoomBoxRestHeight(landscape)).toBe(430)
    expect(zoomBoxRestHeight({ ...portrait, isWideDetail: true })).toBe(300)
    expect(zoomBoxRestHeight(portrait)).toBe(242)
    expect(zoomBoxRestHeight({ ...portrait, pinchExpandsHeight: false })).toBe(242)
  })

  it('asks for nothing at rest, in fill, when wide, or with the growth switched off', () => {
    expect(zoomBoxMinHeight(1, portrait)).toBe(0)
    expect(zoomBoxMinHeight(3, landscape)).toBe(0)
    expect(zoomBoxMinHeight(3, { ...portrait, isWideDetail: true })).toBe(0)
    expect(zoomBoxMinHeight(3, { ...portrait, pinchExpandsHeight: false })).toBe(0)
  })

  it('while the pinch grows the box it asks for the grown height, frame for frame', () => {
    for (const s of [1.01, 1.7, 2.5, 4]) {
      expect(zoomBoxMinHeight(s, portrait)).toBe(zoomBoxHeight(s, portrait))
      expect(laidOut(zoomBoxRestHeight(portrait), zoomBoxMinHeight(s, portrait))).toBe(zoomBoxHeight(s, portrait))
    }
  })

  it('a value left over from the other orientation cannot shrink the box', () => {
    // What the old animated `height` did: 242 kept in a 430 high landscape box.
    expect(laidOut(zoomBoxRestHeight(landscape), zoomBoxMinHeight(1, portrait))).toBe(430)
    expect(laidOut(zoomBoxRestHeight(portrait), zoomBoxMinHeight(1, landscape))).toBe(242)
  })

  it('never goes under the rest height, even where half the page is less than 16:9', () => {
    const squat: ZoomBoxParams = { ...base, defaultHeight: 338, maxHeight: 300 }
    expect(zoomBoxHeight(3, squat)).toBe(338)
    expect(zoomBoxMinHeight(3, squat)).toBe(0)
  })
})
