/**
 * The pure model of the Devices grid editor (planning#1431): where a device goes, how wide a cell is, what its label
 * shows, and what a change of family or density leaves behind. Every function returns a new draft; the editor holds
 * the draft in local state and writes it once, on Save.
 */
import {
  GRID_PRESET_LABEL_MAX,
  GRID_PRESET_NAME_MAX,
  GRID_PRESET_SLOTS,
  gridPresetViolation,
} from '@dominevo/types/client'
import type {
  GridCell,
  GridPreset,
  GridPresetDensity,
  GridPresetDraft,
  GridPresetFamily,
  GridPresetInput,
  GridPresetRefusal,
} from './grid-preset-types.js'

export interface GridShape {
  readonly cols: number
  readonly rows: number
}

export function gridShapeOf(family: GridPresetFamily, density: GridPresetDensity): GridShape {
  return GRID_PRESET_SLOTS[density][family]
}

export function slotCount(family: GridPresetFamily, density: GridPresetDensity): number {
  const { cols, rows } = gridShapeOf(family, density)
  return cols * rows
}

export const NEW_DRAFT: GridPresetDraft = { name: '', title: '', family: 'large', density: 'extended', cells: [] }

export function draftOf(preset: GridPreset): GridPresetDraft {
  return { name: preset.name, title: preset.title ?? '', family: preset.family, density: preset.density, cells: preset.cells }
}

/** The cell that starts at `slot`, if any. */
export function cellStartingAt(cells: readonly GridCell[], slot: number): GridCell | undefined {
  return cells.find((cell) => cell.slot === slot)
}

/** The cell that covers `slot` (a wide cell covers two). */
export function cellCovering(cells: readonly GridCell[], slot: number): GridCell | undefined {
  return cells.find((cell) => slot >= cell.slot && slot < cell.slot + cell.span)
}

/** Slots 0..n-1 that no cell covers. */
export function freeSlots(draft: GridPresetDraft): readonly number[] {
  const count = slotCount(draft.family, draft.density)
  return Array.from({ length: count }, (_, slot) => slot).filter((slot) => cellCovering(draft.cells, slot) === undefined)
}

/** A wide cell starts on an even column of its row. */
export function startsWideCell(draft: GridPresetDraft, slot: number): boolean {
  const { cols } = gridShapeOf(draft.family, draft.density)
  return (slot % cols) % 2 === 0
}

/** Whether the cell starting at `slot` may become 2 slots wide: an even column, and the slot after it free. */
export function canWiden(draft: GridPresetDraft, slot: number): boolean {
  const cell = cellStartingAt(draft.cells, slot)
  if (cell === undefined || cell.span === 2) return false
  if (!startsWideCell(draft, slot)) return false
  const next = slot + 1
  return next < slotCount(draft.family, draft.density) && cellCovering(draft.cells, next) === undefined
}

/** What a pick into an empty slot did: the new draft, or why not. */
export type PlaceResult =
  | { readonly kind: 'placed'; readonly draft: GridPresetDraft }
  | { readonly kind: 'refused'; readonly reason: GridPresetRefusal }

/** Puts a device into an empty slot (span 1). A device appears once: a second place for it is refused. */
export function placeDevice(draft: GridPresetDraft, slot: number, deviceId: number): PlaceResult {
  if (slot < 0 || slot >= slotCount(draft.family, draft.density)) return { kind: 'refused', reason: 'slot-out-of-range' }
  if (cellCovering(draft.cells, slot) !== undefined) return { kind: 'refused', reason: 'overlap' }
  if (draft.cells.some((cell) => cell.deviceId === deviceId)) return { kind: 'refused', reason: 'duplicate-device' }
  return { kind: 'placed', draft: { ...draft, cells: sortedCells([...draft.cells, { slot, span: 1, deviceId }]) } }
}

/**
 * Swaps the device of the cell starting at `slot`, keeping its width but NOT its label: an old label on another device
 * would name the wrong thing. A device already placed elsewhere is refused.
 */
export function replaceDevice(draft: GridPresetDraft, slot: number, deviceId: number): PlaceResult {
  const cell = cellStartingAt(draft.cells, slot)
  if (cell === undefined) return placeDevice(draft, slot, deviceId)
  if (draft.cells.some((other) => other.slot !== slot && other.deviceId === deviceId)) {
    return { kind: 'refused', reason: 'duplicate-device' }
  }
  const { label: _dropped, ...rest } = cell
  return {
    kind: 'placed',
    draft: { ...draft, cells: draft.cells.map((c) => (c.slot === slot ? { ...rest, deviceId } : c)) },
  }
}

export function removeCell(draft: GridPresetDraft, slot: number): GridPresetDraft {
  return { ...draft, cells: draft.cells.filter((cell) => cell.slot !== slot) }
}

/** 1 or 2 slots wide. Widening needs {@link canWiden}; narrowing always works. Anything else leaves the draft as it is. */
export function setSpan(draft: GridPresetDraft, slot: number, span: 1 | 2): GridPresetDraft {
  const cell = cellStartingAt(draft.cells, slot)
  if (cell === undefined || cell.span === span) return draft
  if (span === 2 && !canWiden(draft, slot)) return draft
  return { ...draft, cells: draft.cells.map((c) => (c.slot === slot ? { ...c, span } : c)) }
}

/** The label as it is stored: trimmed, at most the limit; empty means "no label" (the device name shows). */
export function normalizeLabel(raw: string): string | undefined {
  const trimmed = raw.trim().slice(0, GRID_PRESET_LABEL_MAX).trim()
  return trimmed === '' ? undefined : trimmed
}

export function setLabel(draft: GridPresetDraft, slot: number, raw: string): GridPresetDraft {
  const label = normalizeLabel(raw)
  return {
    ...draft,
    cells: draft.cells.map((cell) => {
      if (cell.slot !== slot) return cell
      const { label: _old, ...rest } = cell
      return label === undefined ? rest : { ...rest, label }
    }),
  }
}

/** What a cell shows: its label, else the device's name. */
export function shownName(cell: GridCell, deviceName: string): string {
  return cell.label ?? deviceName
}

export function setName(draft: GridPresetDraft, name: string): GridPresetDraft {
  return { ...draft, name: name.slice(0, GRID_PRESET_NAME_MAX) }
}

export function setTitle(draft: GridPresetDraft, title: string): GridPresetDraft {
  return { ...draft, title: title.slice(0, GRID_PRESET_NAME_MAX) }
}

/** The title is drawn over a Large grid only: a Medium one needs all of its height for the devices. */
export function drawsTitle(draft: Pick<GridPresetDraft, 'family'>): boolean {
  return draft.family === 'large'
}

export interface LayoutChange {
  readonly family: GridPresetFamily
  readonly density: GridPresetDensity
}

export interface LayoutChangeResult {
  /** The draft with the new layout and only the cells that fit. */
  readonly draft: GridPresetDraft
  /** The cells that do not fit the new grid, in slot order: the editor names them and asks before dropping them. */
  readonly dropped: readonly GridCell[]
}

function sortedCells(cells: readonly GridCell[]): readonly GridCell[] {
  return [...cells].sort((a, b) => a.slot - b.slot)
}

/**
 * Applies a new family and/or density. A cell whose slot is still valid keeps it (a wide cell needs an even column and
 * two free slots); only a cell that no longer fits moves, to the first free valid slot in reading order. One the new
 * grid has no room for is listed in `dropped`, never lost silently: the editor names them and asks before applying.
 */
export function changeLayout(draft: GridPresetDraft, next: LayoutChange): LayoutChangeResult {
  const total = slotCount(next.family, next.density)
  const { cols } = gridShapeOf(next.family, next.density)
  const taken = new Set<number>()
  const fits = (slot: number, span: number): boolean => {
    if (slot + span > total) return false
    if (span === 2 && (slot % cols) % 2 !== 0) return false
    for (let s = slot; s < slot + span; s += 1) if (taken.has(s)) return false
    return true
  }
  const claim = (slot: number, span: number): void => {
    for (let s = slot; s < slot + span; s += 1) taken.add(s)
  }
  const ordered = sortedCells(draft.cells)
  const kept = new Map<GridCell, GridCell>()
  for (const cell of ordered) {
    if (!fits(cell.slot, cell.span)) continue
    claim(cell.slot, cell.span)
    kept.set(cell, cell)
  }
  const dropped: GridCell[] = []
  for (const cell of ordered) {
    if (kept.has(cell)) continue
    let slot = 0
    while (slot < total && !fits(slot, cell.span)) slot += 1
    if (slot >= total) {
      dropped.push(cell)
      continue
    }
    claim(slot, cell.span)
    kept.set(cell, { ...cell, slot })
  }
  return { draft: { ...draft, family: next.family, density: next.density, cells: sortedCells([...kept.values()]) }, dropped }
}

/** The first rule the draft breaks, or `null`. */
export function violationOf(draft: GridPresetDraft): GridPresetRefusal | null {
  return gridPresetViolation({ family: draft.family, density: draft.density, cells: [...draft.cells] })
}

/** A body the hub can save: named, within the limits, nothing broken. */
export function saveBlocker(draft: GridPresetDraft): 'name' | GridPresetRefusal | null {
  if (draft.name.trim() === '') return 'name'
  return violationOf(draft)
}

function sameCells(a: readonly GridCell[], b: readonly GridCell[]): boolean {
  if (a.length !== b.length) return false
  const left = sortedCells(a)
  const right = sortedCells(b)
  return left.every((cell, i) => {
    const other = right[i]
    return other !== undefined && cell.slot === other.slot && cell.span === other.span && cell.deviceId === other.deviceId && cell.label === other.label
  })
}

export function isDirty(draft: GridPresetDraft, saved: GridPresetDraft): boolean {
  return (
    draft.name.trim() !== saved.name.trim() ||
    draft.title.trim() !== saved.title.trim() ||
    draft.family !== saved.family ||
    draft.density !== saved.density ||
    !sameCells(draft.cells, saved.cells)
  )
}

/** The body of a save: a create has no id; a replace carries the id and the version it was read at. */
export function toInput(draft: GridPresetDraft, stored: Pick<GridPreset, 'id' | 'version' | 'title'> | null): GridPresetInput {
  const title = draft.title.trim()
  const body = { name: draft.name.trim(), family: draft.family, density: draft.density, cells: sortedCells(draft.cells), ...(title === '' ? {} : { title }) }
  // A replace that says nothing about the title keeps the stored one: an empty one takes it away.
  const cleared = title === '' && stored?.title !== undefined ? { title: '' } : {}
  return stored === null ? body : { ...body, ...cleared, id: stored.id, version: stored.version }
}

/** The device ids a draft shows, for the tile read. */
export function deviceIdsOf(draft: GridPresetDraft): readonly number[] {
  return draft.cells.map((cell) => cell.deviceId)
}

/** The grid as rows of slots, for drawing: per row, the cells that start in it and the empty slots, left to right. */
export type GridItem =
  | { readonly kind: 'cell'; readonly cell: GridCell }
  | { readonly kind: 'empty'; readonly slot: number }

export function rowsOf(draft: GridPresetDraft): readonly (readonly GridItem[])[] {
  const { cols, rows } = gridShapeOf(draft.family, draft.density)
  return Array.from({ length: rows }, (_, row) => {
    const items: GridItem[] = []
    for (let col = 0; col < cols; col += 1) {
      const slot = row * cols + col
      const cell = cellCovering(draft.cells, slot)
      if (cell === undefined) items.push({ kind: 'empty', slot })
      else if (cell.slot === slot) items.push({ kind: 'cell', cell })
    }
    return items
  })
}
