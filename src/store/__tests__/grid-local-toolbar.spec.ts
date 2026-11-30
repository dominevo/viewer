import { describe, it, expect, vi } from 'vitest'

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
}))

import {
  parseGridLocal,
  resolveGridToolbar,
  resolveGridToolbarOffset,
  withGridToolbar,
  updateGridLocalEntry,
  resetGridLocalEntry,
} from '../grid-local-store.js'

describe('grid toolbar position (device-local)', () => {
  it('defaults to auto', () => {
    expect(resolveGridToolbar(undefined)).toBe('auto')
    expect(resolveGridToolbar({})).toBe('auto')
  })

  it('a pinned side is stored; auto is stored as absence', () => {
    const left = withGridToolbar({}, 'left')
    expect(left.toolbar).toBe('left')
    expect(resolveGridToolbar(left)).toBe('left')
    expect('toolbar' in withGridToolbar(left, 'auto')).toBe(false)
  })

  it('keeps the entry\'s other fields', () => {
    expect(withGridToolbar({ quality: 'high' }, 'bottom')).toEqual({ quality: 'high', toolbar: 'bottom' })
  })

  it('an entry that says nothing is dropped from the document', () => {
    const doc = updateGridLocalEntry(resetGridLocalEntry(), 'g1', (e) => withGridToolbar(e, 'right'))
    expect(doc.byId['g1']?.toolbar).toBe('right')
    expect(updateGridLocalEntry(doc, 'g1', (e) => withGridToolbar(e, 'auto')).byId).toEqual({})
  })

  it('round-trips through the persisted JSON and drops a value this build does not know', () => {
    const json = JSON.stringify({ byId: { g1: { toolbar: 'right' }, g2: { toolbar: 'middle' } } })
    const parsed = parseGridLocal(json)
    expect(parsed.byId['g1']?.toolbar).toBe('right')
    expect(parsed.byId['g2']).toBeUndefined()
  })

  it('top is a side too', () => {
    expect(withGridToolbar({}, 'top').toolbar).toBe('top')
    expect(parseGridLocal(JSON.stringify({ byId: { g1: { toolbar: 'top' } } })).byId['g1']?.toolbar).toBe('top')
  })
})

describe('grid toolbar drop offset (device-local)', () => {
  it('defaults to centred, and a side picked without an offset is centred', () => {
    expect(resolveGridToolbarOffset(undefined)).toBe(0.5)
    expect(resolveGridToolbarOffset(withGridToolbar({}, 'left'))).toBe(0.5)
  })

  it('stores where along the side it was dropped, next to the side', () => {
    const e = withGridToolbar({ quality: 'high' }, 'right', 0.2)
    expect(e).toEqual({ quality: 'high', toolbar: 'right', toolbarOffset: 0.2 })
    expect(resolveGridToolbarOffset(e)).toBe(0.2)
  })

  it('the centre is stored as absence, and picking another side resets it', () => {
    const dropped = withGridToolbar({}, 'left', 0.9)
    expect('toolbarOffset' in withGridToolbar(dropped, 'left', 0.5)).toBe(false)
    expect('toolbarOffset' in withGridToolbar(dropped, 'right')).toBe(false)
  })

  it('auto drops the offset with the side', () => {
    expect(withGridToolbar(withGridToolbar({}, 'left', 0.9), 'auto')).toEqual({})
  })

  it('clamps an offset outside 0..1', () => {
    expect(withGridToolbar({}, 'left', 4).toolbarOffset).toBe(1)
    expect(withGridToolbar({}, 'left', -4).toolbarOffset).toBe(0)
  })

  it('round-trips the persisted JSON; an old value without an offset parses centred', () => {
    const json = JSON.stringify({
      byId: { new: { toolbar: 'bottom', toolbarOffset: 0.75 }, old: { toolbar: 'left' }, bad: { toolbar: 'left', toolbarOffset: 'x' } },
    })
    const parsed = parseGridLocal(json)
    expect(resolveGridToolbarOffset(parsed.byId['new'])).toBe(0.75)
    expect(resolveGridToolbar(parsed.byId['old'])).toBe('left')
    expect(resolveGridToolbarOffset(parsed.byId['old'])).toBe(0.5)
    expect(parsed.byId['bad']).toEqual({ toolbar: 'left' })
  })

  it('an offset with no pinned side is dropped (auto stays auto)', () => {
    expect(parseGridLocal(JSON.stringify({ byId: { g: { toolbarOffset: 0.2 } } })).byId).toEqual({})
  })
})
