import { describe, expect, it } from 'vitest'
import {
  anchorAt, anchorPoint, canvasScale, clampZoom, currentPage, layoutPages, maxZoomFor, pageWindow, PDF_GAP, PDF_PADDING, safePageSize, stepZoom,
} from '../pdf-layout.js'
import { PDF_LIMITS } from '../pdf-limits.js'

const A4 = { width: 595, height: 842 }
const pages = (n: number) => Array.from({ length: n }, () => A4)
const PHONE = { width: 390, height: 700 }

describe('pdf layout', () => {
  it('gives every page the width of a phone less its gutters, one under the other', () => {
    const { boxes, width, height } = layoutPages([A4, { width: 842, height: 595 }], PHONE.width, 1)
    expect(width).toBe(390)
    expect(boxes.map((b) => b.width)).toEqual([358, 358])
    expect(boxes[0]?.top).toBe(PDF_PADDING)
    expect(boxes[1]?.top).toBeCloseTo(PDF_PADDING + (358 * 842) / 595 + PDF_GAP)
    expect(height).toBeCloseTo((boxes[1]?.top ?? 0) + (358 * 595) / 842 + PDF_PADDING)
  })

  it('stops at 720 on a computer, centred, and scrolls sideways once zoomed past the view', () => {
    expect(layoutPages([A4], 1160, 1).boxes[0]).toMatchObject({ width: 720, left: 220 })
    expect(layoutPages([A4], 390, 2)).toMatchObject({ width: 748 })
  })

  it('does not believe a page that claims no size, or an absurd one', () => {
    for (const bad of [{ width: 0, height: 10 }, { width: 10, height: 0 }, { width: 1, height: 1e9 }, { width: NaN, height: 5 }]) {
      expect(safePageSize(bad)).toEqual({ width: 210, height: 297 })
    }
    expect(safePageSize(A4)).toEqual(A4)
  })
})

describe('page window', () => {
  const layout = layoutPages(pages(200), PHONE.width, 1)

  it('keeps the visible pages and one on each side, at the start, in the middle and at the end of 200 pages', () => {
    expect(pageWindow(layout, 0, PHONE.height)).toEqual({ visible: [0, 1], keep: [0, 1, 2] })
    const top = layout.boxes[100]?.top ?? 0
    expect(pageWindow(layout, top, PHONE.height)).toEqual({ visible: [100, 101], keep: [100, 101, 102, 99] })
    expect(pageWindow(layout, layout.height - PHONE.height, PHONE.height).keep.every((i) => i >= 196)).toBe(true)
  })

  it('never keeps more than the limit, however many pages are on the screen', () => {
    const slides = layoutPages(Array.from({ length: 500 }, () => ({ width: 500, height: 30 })), 390, 0.5)
    const { visible, keep } = pageWindow(slides, 1000, 900)
    expect(visible.length).toBeGreaterThan(PDF_LIMITS.maxDrawnPages)
    expect(keep).toHaveLength(PDF_LIMITS.maxDrawnPages)
  })

  it('has no page for an empty document and still one when the view has no height yet', () => {
    expect(pageWindow(layoutPages([], 390, 1), 0, 700)).toEqual({ visible: [], keep: [] })
    expect(pageWindow(layout, 0, 0).keep).toContain(0)
  })
})

describe('page counter', () => {
  const layout = layoutPages(pages(4), PHONE.width, 1)

  it('names the page most in view, and the last one at the end', () => {
    expect(currentPage(layout, 0, PHONE.height)).toBe(1)
    expect(currentPage(layout, 400, PHONE.height)).toBe(2)
    expect(currentPage(layoutPages(pages(4), 1160, 0.5), 0, 700)).toBe(1)
    expect(currentPage(layout, layout.height - PHONE.height, PHONE.height)).toBe(4)
  })

  it('stays on page 1 of a document shorter than the view', () => {
    expect(currentPage(layoutPages(pages(1), 390, 0.5), 0, 2000)).toBe(1)
  })
})

describe('canvas memory', () => {
  it("draws at the screen's own density while it fits", () => {
    expect(canvasScale({ width: 358, height: 507 }, 3, 4)).toBe(3)
  })

  it('stays inside the limits of one page, of all pages and of one side at full zoom', () => {
    const big = { width: 358 * 4, height: 507 * 4 }
    for (const count of [1, 3, 12]) {
      const scale = canvasScale(big, 3, count)
      const pixels = big.width * big.height * scale * scale
      expect(pixels).toBeLessThanOrEqual(PDF_LIMITS.maxPagePixels * 1.001)
      expect(pixels * count).toBeLessThanOrEqual(PDF_LIMITS.maxTotalPixels * 1.001)
    }
    const strip = { width: 100, height: 40_000 }
    expect(strip.height * canvasScale(strip, 3, 1)).toBeLessThanOrEqual(PDF_LIMITS.maxCanvasSide)
  })
})

describe('zoom', () => {
  it('walks the steps from wherever a pinch left it and stops at both ends', () => {
    expect(stepZoom(1, 1, 4)).toBe(1.25)
    expect(stepZoom(1.7, 1, 4)).toBe(2)
    expect(stepZoom(1.7, -1, 4)).toBe(1.5)
    expect(stepZoom(4, 1, 4)).toBe(4)
    expect(stepZoom(0.5, -1, 4)).toBe(0.5)
    expect(clampZoom(Number.NaN, 4)).toBe(1)
  })

  it('keeps the longest document it accepts inside what a browser lays out', () => {
    const many = pages(PDF_LIMITS.maxPages)
    const max = maxZoomFor(many, 1160)
    expect(max).toBeLessThan(4)
    expect(layoutPages(many, 1160, max).height).toBeLessThanOrEqual(PDF_LIMITS.maxContentHeight * 1.05)
    expect(maxZoomFor(pages(4), 390)).toBe(4)
  })

  it('finds the same spot of the same page after a zoom', () => {
    const before = layoutPages(pages(20), 390, 1)
    const box = before.boxes[7]
    if (box === undefined) throw new Error('no page')
    const anchor = anchorAt(before, box.left + box.width / 4, box.top + box.height / 2)
    const after = layoutPages(pages(20), 390, 3)
    const spot = anchorPoint(after, anchor)
    const moved = after.boxes[7]
    if (moved === undefined) throw new Error('no page')
    expect(spot.x).toBeCloseTo(moved.left + moved.width / 4)
    expect(spot.y).toBeCloseTo(moved.top + moved.height / 2)
  })
})
