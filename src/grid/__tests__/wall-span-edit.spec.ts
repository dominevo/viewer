import { describe, expect, it } from 'vitest'
import {
  beginSpanEdit,
  canCustomiseWall,
  committedSpans,
  isSpanEditDirty,
  pageLayoutOf,
  pageSpansOf,
  resetSpanEdit,
  resizeInEdit,
  shownLayoutOf,
} from '../wall-span-edit.js'

const stored = { '1': { cw: 2, ch: 1 } } as const

describe('the editing session', () => {
  it('starts from what the wall stores and is not dirty', () => {
    const e = beginSpanEdit('portrait', stored)
    expect(e.orientation).toBe('portrait')
    expect(isSpanEditDirty(e)).toBe(false)
  })
  it('a resize is a draft; Cancel is simply dropping it (the base is intact)', () => {
    const e = resizeInEdit(beginSpanEdit('portrait', stored), 2, { cw: 2, ch: 2 })
    expect(e.draft).toEqual({ '1': { cw: 2, ch: 1 }, '2': { cw: 2, ch: 2 } })
    expect(e.base).toEqual(stored)
    expect(isSpanEditDirty(e)).toBe(true)
  })
  it('1x1 clears a tile, reset clears all', () => {
    const e = resizeInEdit(beginSpanEdit('landscape', stored), 1, { cw: 1, ch: 1 })
    expect(e.draft).toEqual({})
    expect(resetSpanEdit(beginSpanEdit('landscape', stored)).draft).toEqual({})
  })
  it('Done stores only the cameras still on the wall', () => {
    const e = resizeInEdit(beginSpanEdit('portrait', stored), 9, { cw: 2, ch: 2 })
    expect(committedSpans(e, [1, 2])).toEqual({ '1': { cw: 2, ch: 1 } })
  })
})

describe('who can be customised', () => {
  it('every wall except Motion and an ad-hoc one', () => {
    expect(canCustomiseWall({ adhoc: false, motion: false })).toBe(true)
    expect(canCustomiseWall({ adhoc: false, motion: true })).toBe(false)
    expect(canCustomiseWall({ adhoc: true, motion: false })).toBe(false)
  })
})

describe('what the embed is given', () => {
  it('Custom is columns (two cameras still get two) plus spans', () => {
    expect(pageLayoutOf('custom', 2, 'landscape')).toBe(2)
    expect(pageLayoutOf('custom', 9, 'landscape')).toBe(4)
    expect(pageLayoutOf('custom', 9, 'portrait')).toBe(2)
    expect(pageLayoutOf('auto', 9, 'portrait')).toBe('auto')
    expect(pageLayoutOf(3, 9, 'portrait')).toBe(3)
  })
  it('spans reach the page on a Custom wall or while editing, never on Auto', () => {
    expect(pageSpansOf('custom', null, stored, [1])).toEqual(stored)
    expect(pageSpansOf('auto', null, stored, [1])).toEqual({})
    const e = resizeInEdit(beginSpanEdit('portrait', {}), 1, { cw: 1, ch: 2 })
    expect(pageSpansOf('custom', e, stored, [1])).toEqual({ '1': { cw: 1, ch: 2 } })
  })
})

describe('shownLayoutOf', () => {
  it('Motion (not customisable) shows a stored custom as Auto', () => {
    expect(shownLayoutOf('custom', false, true)).toBe('auto')
    expect(shownLayoutOf(3, false, true)).toBe(3)
  })
  it('an embed page without the editor shows custom as Auto; one not yet heard from is assumed able', () => {
    expect(shownLayoutOf('custom', true, false)).toBe('auto')
    expect(shownLayoutOf('custom', true, null)).toBe('custom')
    expect(shownLayoutOf('custom', true, true)).toBe('custom')
  })
})
