import { describe, it, expect } from 'vitest'
import {
  autoEdge,
  parseToolbarPosition,
  resolveToolbarPlacement,
  toolbarOffsets,
  wallEdgeInsets,
  TOOLBAR_GUTTER,
} from '../grid-toolbar-placement.js'

describe('resolveToolbarPlacement', () => {
  it('auto: a left rail in landscape', () => {
    expect(resolveToolbarPlacement({ position: 'auto', width: 1180, height: 820 })).toEqual({
      edge: 'left',
      orientation: 'vertical',
    })
    // phone landscape
    expect(resolveToolbarPlacement({ position: 'auto', width: 844, height: 390 }).edge).toBe('left')
  })

  it('auto: a bottom bar in portrait, and on a square window', () => {
    expect(resolveToolbarPlacement({ position: 'auto', width: 390, height: 844 })).toEqual({
      edge: 'bottom',
      orientation: 'horizontal',
    })
    expect(autoEdge(800, 800)).toBe('bottom')
  })

  it('a pinned side wins over the window, in both orientations', () => {
    for (const [width, height] of [[1180, 820], [390, 844]] as const) {
      expect(resolveToolbarPlacement({ position: 'right', width, height })).toEqual({
        edge: 'right',
        orientation: 'vertical',
      })
      expect(resolveToolbarPlacement({ position: 'bottom', width, height })).toEqual({
        edge: 'bottom',
        orientation: 'horizontal',
      })
      expect(resolveToolbarPlacement({ position: 'left', width, height }).edge).toBe('left')
    }
  })
})

describe('parseToolbarPosition', () => {
  it('accepts the four values and nothing else', () => {
    expect(parseToolbarPosition('auto')).toBe('auto')
    expect(parseToolbarPosition('right')).toBe('right')
    expect(parseToolbarPosition('top')).toBeNull()
    expect(parseToolbarPosition(3)).toBeNull()
    expect(parseToolbarPosition(undefined)).toBeNull()
  })
})

describe('toolbarOffsets', () => {
  const notched = { top: 24, bottom: 34, left: 47, right: 47 }
  it('a rail stands off its own side by inset + gutter and stays inside the vertical insets', () => {
    expect(toolbarOffsets('left', notched)).toEqual({
      top: 24 + TOOLBAR_GUTTER,
      bottom: 34 + TOOLBAR_GUTTER,
      left: 47 + TOOLBAR_GUTTER,
      right: 0,
    })
    expect(toolbarOffsets('right', notched).right).toBe(47 + TOOLBAR_GUTTER)
    expect(toolbarOffsets('right', notched).left).toBe(0)
  })
  it('a bottom bar clears the home indicator and the side insets', () => {
    expect(toolbarOffsets('bottom', notched)).toEqual({ top: 0, bottom: 34 + TOOLBAR_GUTTER, left: 47, right: 47 })
  })
  it('no insets leaves the plain gutter', () => {
    const none = { top: 0, bottom: 0, left: 0, right: 0 }
    expect(toolbarOffsets('bottom', none).bottom).toBe(TOOLBAR_GUTTER)
  })
})

describe('wallEdgeInsets', () => {
  const insets = { top: 24, bottom: 34, left: 47, right: 47 }
  it('keeps every inset when the wall owns the window', () => {
    expect(wallEdgeInsets(insets, 'none')).toEqual(insets)
  })
  it('drops the right inset beside the timeline rail', () => {
    expect(wallEdgeInsets(insets, 'wide')).toEqual({ ...insets, right: 0 })
  })
  it('drops the bottom inset above the timeline column', () => {
    expect(wallEdgeInsets(insets, 'stack')).toEqual({ ...insets, bottom: 0 })
  })
})

describe('timelineBesideWall', () => {
  it('is none unless the timeline is mounted, then follows the layout mode', async () => {
    const { timelineBesideWall } = await import('../grid-toolbar-placement.js')
    expect(timelineBesideWall('wide', true, false)).toBe('none')
    expect(timelineBesideWall('wide', false, true)).toBe('none')
    expect(timelineBesideWall('wide', true, true)).toBe('wide')
    expect(timelineBesideWall('stack', true, true)).toBe('stack')
    expect(timelineBesideWall('phone', true, true)).toBe('none')
  })
})
