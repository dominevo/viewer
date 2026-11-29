import { describe, it, expect, vi } from 'vitest'

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
}))

import {
  parseGridLocal,
  resolveGridToolbar,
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
    const json = JSON.stringify({ byId: { g1: { toolbar: 'right' }, g2: { toolbar: 'top' } } })
    const parsed = parseGridLocal(json)
    expect(parsed.byId['g1']?.toolbar).toBe('right')
    expect(parsed.byId['g2']).toBeUndefined()
  })
})
