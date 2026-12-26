import { describe, expect, it } from 'vitest'

import {
  canWiden,
  changeLayout,
  draftOf,
  freeSlots,
  isDirty,
  normalizeLabel,
  NEW_DRAFT,
  placeDevice,
  removeCell,
  replaceDevice,
  rowsOf,
  saveBlocker,
  setLabel,
  setTitle,
  setSpan,
  shownName,
  toInput,
} from '../grid-preset-model.js'
import type { GridCell, GridPresetDraft } from '../grid-preset-types.js'

const draft = (over: Partial<GridPresetDraft> = {}): GridPresetDraft => ({ name: 'Living room', title: '', family: 'large', density: 'extended', cells: [], ...over })
const cell = (slot: number, span: 1 | 2, deviceId: number, label?: string): GridCell => ({ slot, span, deviceId, ...(label === undefined ? {} : { label }) })

describe('placement', () => {
  it('puts a device into an empty slot, in slot order', () => {
    const a = placeDevice(draft(), 3, 103)
    expect(a.kind === 'placed' && a.draft.cells).toEqual([cell(3, 1, 103)])
    const b = a.kind === 'placed' ? placeDevice(a.draft, 1, 101) : a
    expect(b.kind === 'placed' && b.draft.cells.map((c) => c.slot)).toEqual([1, 3])
  })

  it('refuses a taken slot, a slot outside the grid and a device already placed', () => {
    const d = draft({ cells: [cell(0, 2, 101)] })
    expect(placeDevice(d, 1, 102)).toEqual({ kind: 'refused', reason: 'overlap' })
    expect(placeDevice(d, 8, 102)).toEqual({ kind: 'refused', reason: 'slot-out-of-range' })
    expect(placeDevice(d, 2, 101)).toEqual({ kind: 'refused', reason: 'duplicate-device' })
  })

  it('swapping the device keeps the width and drops the label of the old device', () => {
    const d = draft({ cells: [cell(0, 2, 101, 'Blind'), cell(2, 1, 102)] })
    const swapped = replaceDevice(d, 0, 103)
    expect(swapped.kind === 'placed' && swapped.draft.cells[0]).toEqual({ slot: 0, span: 2, deviceId: 103 })
    expect(replaceDevice(d, 0, 102)).toEqual({ kind: 'refused', reason: 'duplicate-device' })
  })

  it('lists the free slots, a wide cell covering two', () => {
    expect(freeSlots(draft({ cells: [cell(0, 2, 101), cell(3, 1, 102)] }))).toEqual([2, 4, 5, 6, 7])
  })

  it('removes a cell', () => {
    expect(removeCell(draft({ cells: [cell(0, 1, 101), cell(1, 1, 102)] }), 0).cells).toEqual([cell(1, 1, 102)])
  })
})

describe('span', () => {
  it('widens on an even column with the next slot free', () => {
    const d = draft({ cells: [cell(0, 1, 101)] })
    expect(canWiden(d, 0)).toBe(true)
    expect(setSpan(d, 0, 2).cells).toEqual([cell(0, 2, 101)])
  })

  it('does not widen on an odd column, over a neighbour, or at the last slot', () => {
    const odd = draft({ cells: [cell(1, 1, 101)] })
    expect(canWiden(odd, 1)).toBe(false)
    expect(setSpan(odd, 1, 2)).toBe(odd)
    const next = draft({ cells: [cell(0, 1, 101), cell(1, 1, 102)] })
    expect(setSpan(next, 0, 2)).toBe(next)
    const last = draft({ family: 'medium', density: 'extended', cells: [cell(1, 1, 101)] })
    expect(canWiden(last, 1)).toBe(false)
  })

  it('narrows a wide cell back to one slot', () => {
    expect(setSpan(draft({ cells: [cell(0, 2, 101)] }), 0, 1).cells).toEqual([cell(0, 1, 101)])
  })

  it('uses the columns of the density: slot 2 is even in a 4-column grid, slot 1 is not', () => {
    const d = draft({ density: 'compact', cells: [cell(2, 1, 101), cell(5, 1, 102)] })
    expect(canWiden(d, 2)).toBe(true)
    expect(canWiden(d, 5)).toBe(false)
  })
})

describe('label', () => {
  it('trims, and empty means no label', () => {
    expect(normalizeLabel('  Blind  ')).toBe('Blind')
    expect(normalizeLabel('   ')).toBeUndefined()
  })

  it('cuts at 32 characters', () => {
    expect(normalizeLabel('x'.repeat(40))).toBe('x'.repeat(32))
    expect(normalizeLabel(`${'x'.repeat(31)}  tail`)).toBe('x'.repeat(31))
  })

  it('sets and clears the label of one cell, leaving the others', () => {
    const d = draft({ cells: [cell(0, 1, 101), cell(1, 1, 102, 'Old')] })
    const set = setLabel(d, 0, ' Desk ')
    expect(set.cells).toEqual([cell(0, 1, 101, 'Desk'), cell(1, 1, 102, 'Old')])
    expect(setLabel(set, 0, '').cells[0]).toEqual({ slot: 0, span: 1, deviceId: 101 })
  })

  it('shows the label, else the device name', () => {
    expect(shownName(cell(0, 1, 101, 'Blind'), 'Living room blind')).toBe('Blind')
    expect(shownName(cell(0, 1, 101), 'Living room blind')).toBe('Living room blind')
  })
})

describe('changing the family or density', () => {
  it('keeps the slot of every cell that is still valid, gaps included', () => {
    const d = draft({ cells: [cell(1, 1, 101), cell(4, 1, 102), cell(7, 1, 103)] })
    const result = changeLayout(d, { family: 'large', density: 'compact' })
    expect(result.dropped).toEqual([])
    expect(result.draft.cells.map((c) => [c.slot, c.deviceId])).toEqual([[1, 101], [4, 102], [7, 103]])
  })

  it('keeps labels and widths', () => {
    const d = draft({ cells: [cell(2, 2, 101, 'Blind'), cell(5, 1, 102)] })
    const result = changeLayout(d, { family: 'large', density: 'compact' })
    expect(result.draft.cells).toEqual([cell(2, 2, 101, 'Blind'), cell(5, 1, 102)])
  })

  it('moves only the cell that no longer fits, to the first free slot, and keeps its width and label', () => {
    const d = draft({ density: 'compact', cells: [cell(0, 1, 101), cell(2, 2, 102, 'Blind'), cell(15, 1, 103)] })
    const result = changeLayout(d, { family: 'large', density: 'extended' })
    expect(result.dropped).toEqual([])
    expect(result.draft.cells).toEqual([cell(0, 1, 101), cell(1, 1, 103), cell(2, 2, 102, 'Blind')])
  })

  it('never puts a wide cell on an odd column: it is moved to an even one or listed', () => {
    const d = draft({ density: 'compact', family: 'medium', cells: [cell(0, 1, 101), cell(2, 2, 102)] })
    const result = changeLayout(d, { family: 'medium', density: 'extended' })
    expect(result.dropped.map((c) => c.deviceId)).toEqual([102])
    expect(result.draft.cells).toEqual([cell(0, 1, 101)])
    const alone = changeLayout(draft({ density: 'compact', family: 'medium', cells: [cell(2, 2, 102)] }), { family: 'medium', density: 'extended' })
    expect(alone.draft.cells).toEqual([cell(0, 2, 102)])
  })

  it('lists, in reading order, the cells the smaller grid has no room for, and keeps the rest', () => {
    const d = draft({ cells: [cell(0, 1, 101), cell(2, 1, 102), cell(5, 1, 103), cell(6, 2, 104)] })
    const result = changeLayout(d, { family: 'medium', density: 'extended' })
    expect(result.dropped.map((c) => c.deviceId)).toEqual([103, 104])
    expect(result.draft.cells).toEqual([cell(0, 1, 101), cell(1, 1, 102)])
  })

  it('does not drop a cell that fits somewhere, whatever its old slot was', () => {
    const d = draft({ density: 'compact', cells: [cell(15, 1, 101)] })
    const result = changeLayout(d, { family: 'medium', density: 'extended' })
    expect(result.dropped).toEqual([])
    expect(result.draft.cells).toEqual([cell(0, 1, 101)])
  })
})

describe('violations and saving', () => {
  it('needs a name, then the hub rules', () => {
    expect(saveBlocker(draft({ name: '  ' }))).toBe('name')
    expect(saveBlocker(draft({ cells: [cell(1, 2, 101)] }))).toBe('span-misaligned')
    expect(saveBlocker(draft({ cells: [cell(0, 1, 101)] }))).toBeNull()
  })

  it('builds a create without id, and a replace with the id and the version it read', () => {
    const d = draft({ name: ' Lights ', cells: [cell(3, 1, 103), cell(0, 1, 101)] })
    expect(toInput(d, null)).toEqual({ name: 'Lights', family: 'large', density: 'extended', cells: [cell(0, 1, 101), cell(3, 1, 103)] })
    expect(toInput(d, { id: 'grp_aaaaaaaaaaaaaaaaaaaaaa', version: 4 })).toMatchObject({ id: 'grp_aaaaaaaaaaaaaaaaaaaaaa', version: 4 })
  })

  it('is dirty on any change and clean again when it matches', () => {
    const saved = draftOf({ id: 'grp_aaaaaaaaaaaaaaaaaaaaaa', name: 'A', family: 'large', density: 'extended', cells: [cell(0, 1, 101)], version: 2, updatedAt: 1 })
    expect(isDirty(saved, saved)).toBe(false)
    expect(isDirty({ ...saved, name: 'B' }, saved)).toBe(true)
    expect(isDirty(setLabel(saved, 0, 'x'), saved)).toBe(true)
    expect(isDirty(NEW_DRAFT, NEW_DRAFT)).toBe(false)
  })
})

describe('rows', () => {
  it('draws a wide cell once and an empty slot where nothing sits', () => {
    const rows = rowsOf(draft({ density: 'compact', family: 'medium', cells: [cell(0, 2, 101), cell(5, 1, 102)] }))
    expect(rows).toHaveLength(2)
    expect(rows[0]?.map((i) => i.kind)).toEqual(['cell', 'empty', 'empty'])
    expect(rows[1]?.map((i) => i.kind)).toEqual(['empty', 'cell', 'empty', 'empty'])
  })
})

describe('the title', () => {
  const stored = { id: 'grp_a', version: 3 }

  it('is sent trimmed, and left out when there is none', () => {
    expect(toInput(draft({ title: '  Ground floor ' }), null)).toMatchObject({ title: 'Ground floor' })
    expect(toInput(draft(), null)).not.toHaveProperty('title')
    expect(toInput(draft(), stored)).not.toHaveProperty('title')
  })

  it('is taken away with an empty one, because a save that says nothing keeps it', () => {
    expect(toInput(draft(), { ...stored, title: 'Ground floor' })).toMatchObject({ title: '' })
  })

  it('is an edit of its own, and reads as none on a record without it', () => {
    expect(isDirty(draft({ title: 'Ground floor' }), draft())).toBe(true)
    expect(isDirty(draft({ title: ' ' }), draft())).toBe(false)
    expect(draftOf({ ...stored, name: 'Living room', family: 'large', density: 'extended', cells: [], updatedAt: 1 }).title).toBe('')
    expect(setTitle(draft(), 'x'.repeat(200)).title).toHaveLength(64)
  })
})
