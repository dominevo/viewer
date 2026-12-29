import { describe, it, expect } from 'vitest'
import {
  autoEdge,
  parseToolbarPosition,
  parseToolbarOffset,
  resolveToolbarPlacement,
  toolbarRect,
  nearestToolbarAnchor,
  toolbarPopoverBox,
  TOOLBAR_GUTTER,
  TOOLBAR_POPOVER_GAP,
  TOOLBAR_OFFSET_DEFAULT,
} from '../grid-toolbar-placement.js'

describe('resolveToolbarPlacement', () => {
  it('auto: a left rail in landscape', () => {
    expect(resolveToolbarPlacement({ position: 'auto', width: 1180, height: 820 })).toEqual({
      edge: 'left',
      orientation: 'vertical',
      offset: 0.5,
    })
    // tablet landscape: tall enough for the whole rail
    expect(resolveToolbarPlacement({ position: 'auto', width: 1194, height: 834 }).edge).toBe('left')
  })

  it('auto: a phone in landscape is too short for the rail, so the bar runs along the bottom', () => {
    expect(resolveToolbarPlacement({ position: 'auto', width: 844, height: 390 })).toEqual({
      edge: 'bottom',
      orientation: 'horizontal',
      offset: 0.5,
    })
  })

  it('auto: a bottom bar in portrait, and on a square window', () => {
    expect(resolveToolbarPlacement({ position: 'auto', width: 390, height: 844 })).toEqual({
      edge: 'bottom',
      orientation: 'horizontal',
      offset: 0.5,
    })
    expect(autoEdge(800, 800)).toBe('bottom')
  })

  it('a pinned side wins over the window, in both orientations', () => {
    for (const [width, height] of [[1180, 820], [390, 844]] as const) {
      expect(resolveToolbarPlacement({ position: 'right', width, height })).toEqual({
        edge: 'right',
        orientation: 'vertical',
        offset: 0.5,
      })
      expect(resolveToolbarPlacement({ position: 'bottom', width, height })).toEqual({
        edge: 'bottom',
        orientation: 'horizontal',
        offset: 0.5,
      })
      expect(resolveToolbarPlacement({ position: 'top', width, height })).toEqual({
        edge: 'top',
        orientation: 'horizontal',
        offset: 0.5,
      })
      expect(resolveToolbarPlacement({ position: 'left', width, height }).edge).toBe('left')
    }
  })

  it('a pinned side carries the dropped offset; auto ignores it', () => {
    expect(resolveToolbarPlacement({ position: 'left', offset: 0.2, width: 844, height: 390 }).offset).toBe(0.2)
    expect(resolveToolbarPlacement({ position: 'auto', offset: 0.2, width: 844, height: 390 }).offset).toBe(
      TOOLBAR_OFFSET_DEFAULT,
    )
  })
})

describe('parseToolbarPosition', () => {
  it('accepts the five values and nothing else', () => {
    expect(parseToolbarPosition('auto')).toBe('auto')
    expect(parseToolbarPosition('right')).toBe('right')
    expect(parseToolbarPosition('top')).toBe('top')
    expect(parseToolbarPosition('middle')).toBeNull()
    expect(parseToolbarPosition(3)).toBeNull()
    expect(parseToolbarPosition(undefined)).toBeNull()
  })
})

describe('parseToolbarOffset', () => {
  it('accepts a finite fraction, clamped to 0..1', () => {
    expect(parseToolbarOffset(0.25)).toBe(0.25)
    expect(parseToolbarOffset(-3)).toBe(0)
    expect(parseToolbarOffset(7)).toBe(1)
  })
  it('refuses anything that is not a finite number', () => {
    expect(parseToolbarOffset('0.5')).toBeNull()
    expect(parseToolbarOffset(Number.NaN)).toBeNull()
    expect(parseToolbarOffset(undefined)).toBeNull()
  })
})

// Phone landscape: 844 x 390, a rail 56 wide x 200 tall, a bar the other way up.
const PHONE = { width: 844, height: 390 }
const RAIL = { width: 56, height: 200 }
const BAR = { width: 200, height: 56 }

describe('toolbarRect — the safe area is ignored, only the gutter counts', () => {
  it('a left rail stands one gutter off the window edge, whatever the notch', () => {
    const r = toolbarRect('left', 0.5, RAIL, PHONE)
    expect(r.x).toBe(TOOLBAR_GUTTER)
    expect(r.width).toBe(56)
  })
  it('a right rail hugs the right edge by a gutter', () => {
    const r = toolbarRect('right', 0.5, RAIL, PHONE)
    expect(r.x).toBe(844 - 56 - TOOLBAR_GUTTER)
  })
  it('top and bottom bars hug their side by a gutter', () => {
    expect(toolbarRect('top', 0.5, BAR, PHONE).y).toBe(TOOLBAR_GUTTER)
    expect(toolbarRect('bottom', 0.5, BAR, PHONE).y).toBe(390 - 56 - TOOLBAR_GUTTER)
  })
  it('offset 0.5 centres the bar along its side', () => {
    const r = toolbarRect('left', 0.5, RAIL, PHONE)
    expect(r.y + 100).toBeCloseTo(195, 5)
    const b = toolbarRect('bottom', 0.5, BAR, PHONE)
    expect(b.x + 100).toBeCloseTo(422, 5)
  })
  it('offset 0 and 1 put the bar flush against the gutter at either end — fully on screen', () => {
    expect(toolbarRect('left', 0, RAIL, PHONE).y).toBe(TOOLBAR_GUTTER)
    expect(toolbarRect('left', 1, RAIL, PHONE).y).toBe(390 - 200 - TOOLBAR_GUTTER)
    expect(toolbarRect('top', 1, BAR, PHONE).x).toBe(844 - 200 - TOOLBAR_GUTTER)
  })
  it('an offset outside 0..1 is clamped, never off screen', () => {
    expect(toolbarRect('left', 9, RAIL, PHONE).y).toBe(390 - 200 - TOOLBAR_GUTTER)
    expect(toolbarRect('left', -9, RAIL, PHONE).y).toBe(TOOLBAR_GUTTER)
  })
  it('a bar longer than the window sits at the gutter instead of off screen', () => {
    expect(toolbarRect('left', 0.5, { width: 56, height: 600 }, PHONE).y).toBe(TOOLBAR_GUTTER)
  })
})

describe('nearestToolbarAnchor — which side and where along it', () => {
  const dims = { length: 200 }
  it('a drop near the left edge is the left side', () => {
    expect(nearestToolbarAnchor({ center: { x: 30, y: 195 }, ...dims, container: PHONE })).toEqual({
      position: 'left',
      offset: 0.5,
    })
  })
  it('a drop near the right edge is the right side, and the height decides the offset', () => {
    const a = nearestToolbarAnchor({ center: { x: 830, y: TOOLBAR_GUTTER + 100 }, ...dims, container: PHONE })
    expect(a.position).toBe('right')
    expect(a.offset).toBe(0)
  })
  it('a drop in the top band is the top side; the x decides the offset', () => {
    const a = nearestToolbarAnchor({ center: { x: 844 - TOOLBAR_GUTTER - 100, y: 20 }, ...dims, container: PHONE })
    expect(a).toEqual({ position: 'top', offset: 1 })
  })
  it('a drop near the bottom is the bottom side', () => {
    expect(nearestToolbarAnchor({ center: { x: 422, y: 380 }, ...dims, container: PHONE }).position).toBe('bottom')
  })
  it('a drop in the middle of a landscape window goes to the nearest side', () => {
    expect(nearestToolbarAnchor({ center: { x: 150, y: 195 }, ...dims, container: PHONE }).position).toBe('left')
    expect(nearestToolbarAnchor({ center: { x: 700, y: 195 }, ...dims, container: PHONE }).position).toBe('right')
  })
  it('the offset is clamped, so a drop past the end still keeps the bar on screen', () => {
    const a = nearestToolbarAnchor({ center: { x: 5, y: 370 }, ...dims, container: PHONE })
    expect(a).toEqual({ position: 'left', offset: 1 })
    expect(toolbarRect('left', a.offset, RAIL, PHONE).y + 200).toBeLessThanOrEqual(390)
  })
  it('round-trips: the centre of a rect resolves to the anchor that made it', () => {
    for (const position of ['left', 'right', 'top', 'bottom'] as const) {
      for (const offset of [0, 0.3, 1]) {
        const size = position === 'left' || position === 'right' ? RAIL : BAR
        const r = toolbarRect(position, offset, size, PHONE)
        const a = nearestToolbarAnchor({
          center: { x: r.x + r.width / 2, y: r.y + r.height / 2 },
          length: 200,
          container: PHONE,
        })
        expect(a.position).toBe(position)
        expect(a.offset).toBeCloseTo(offset, 5)
      }
    }
  })
})

describe('toolbarPopoverBox — opens on the wall side of the bar', () => {
  it('beside a left rail, to its right', () => {
    const r = toolbarRect('left', 0, RAIL, PHONE)
    const box = toolbarPopoverBox('left', r, PHONE)
    expect(box.left).toBe(r.x + r.width + TOOLBAR_POPOVER_GAP)
  })
  it('beside a right rail, to its left', () => {
    const r = toolbarRect('right', 0, RAIL, PHONE)
    expect(toolbarPopoverBox('right', r, PHONE).right).toBe(844 - r.x + TOOLBAR_POPOVER_GAP)
  })
  it('above a bottom bar, below a top bar', () => {
    const b = toolbarRect('bottom', 0.5, BAR, PHONE)
    expect(toolbarPopoverBox('bottom', b, PHONE).bottom).toBe(390 - b.y + TOOLBAR_POPOVER_GAP)
    const t = toolbarRect('top', 0.5, BAR, PHONE)
    expect(toolbarPopoverBox('top', t, PHONE).top).toBe(t.y + t.height + TOOLBAR_POPOVER_GAP)
  })
})
