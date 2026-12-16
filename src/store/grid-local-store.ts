/**
 * grid-local-store — per-grid state that belongs to THIS DEVICE and is never
 * part of the operator's account settings.
 *
 * A grid's DEFINITION (name, members, overlays, highlight) is an ACCOUNT
 * setting: a wall tablet signed in as the same user shows the same walls. How
 * the wall is LAID OUT, what it SOUNDS like and which stream tier it pulls are
 * not — a tablet and a phone have different screens, and a tablet on the hall's
 * LAN and a phone on 4G want different tiers. Those answers live here, keyed by
 * grid id:
 *
 *   • audioOnIds — cameras whose audio starts ON when the grid opens
 *   • quality    — the wall's stream tier ('auto' lets the broker pick)
 *   • layout     — 'auto' or a fixed column count (moved here 2026-10-21 by
 *                  `two-levels-migration.ts` out of the grid's `options`)
 *   • toolbar    — where the wall's toolbar sits: 'auto' (the system decides
 *                  from the orientation) or a side the operator pinned
 *                  (`left` | `right` | `top` | `bottom`), with `toolbarOffset`,
 *                  the fraction 0..1 along that side where it was dropped
 *                  (absent ⇒ centred). A device fact: a tablet and a phone are
 *                  held differently.
 *
 * The values on disk before the split are moved here ONCE by
 * `device-local-migration.ts`, which `hydrate()` awaits first.
 */
import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { log } from '../lib/logger.js'
import { isStreamQuality, type StreamQuality } from './settings-store.js'
import { migrateDeviceLocalOnce } from './device-local-migration.js'
import { isGridLayout, type GridLayout } from './grid-store.js'
import type { Orientation } from '../grid/wall-spans.js'
import {
  TOOLBAR_OFFSET_DEFAULT,
  clampOffset,
  parseToolbarOffset,
  parseToolbarPosition,
  type ToolbarPosition,
} from '../grid/grid-toolbar-placement.js'

/** One grid's device-local state. Absent fields = never set. */
export interface GridLocal {
  /** Device ids whose audio starts ON when the grid opens. Absent ⇒ all muted. */
  readonly audioOnIds?: readonly number[]
  /** Stream quality hint for the wall's tiles. Absent ⇒ 'auto'. */
  readonly quality?: StreamQuality
  /** Wall layout on this screen (landscape). Absent ⇒ 'auto'. */
  readonly layout?: GridLayout
  /** The same, held upright — each orientation keeps its own mode. Absent ⇒ the landscape pick. */
  readonly layoutPortrait?: GridLayout
  /** Toolbar position on this device. Absent ⇒ 'auto'. */
  readonly toolbar?: ToolbarPosition
  /** Where along the pinned side the bar was dropped, 0..1. Absent ⇒ centred. */
  readonly toolbarOffset?: number
}

/** The full persisted document, keyed by grid id. */
export interface AppGridLocal {
  readonly byId: Readonly<Record<string, GridLocal>>
}

/** AsyncStorage key for the persisted document. */
export const GRID_LOCAL_STORAGE_KEY = '@dominevo/v2/grid-local'

/** The tier a wall uses when this device has never picked one. */
export const GRID_QUALITY_DEFAULT: StreamQuality = 'auto'

/** An entry that has never been touched. */
export const EMPTY_GRID_LOCAL: GridLocal = Object.freeze({})

export function resetGridLocalEntry(): AppGridLocal {
  return { byId: {} }
}

// ── Pure reducers over ONE grid's entry (unit-tested) ────────────────────────
// Entry-level so the ad-hoc wall (unpersisted, held in screen state) and the
// store share one implementation.

interface MutableGridLocal {
  audioOnIds?: readonly number[]
  quality?: StreamQuality
  layout?: GridLayout
  layoutPortrait?: GridLayout
  toolbar?: ToolbarPosition
  toolbarOffset?: number
}

function compact(entry: GridLocal): GridLocal {
  const next: MutableGridLocal = {}
  if (entry.audioOnIds && entry.audioOnIds.length > 0) next.audioOnIds = entry.audioOnIds
  if (entry.quality) next.quality = entry.quality
  if (entry.layout !== undefined && entry.layout !== 'auto') next.layout = entry.layout
  // Portrait falls back to the landscape pick when absent, so an explicit
  // 'auto' must survive while landscape holds a non-auto mode.
  const landscapePinned = next.layout !== undefined
  if (entry.layoutPortrait !== undefined && (entry.layoutPortrait !== 'auto' || landscapePinned)) {
    next.layoutPortrait = entry.layoutPortrait
  }
  if (entry.toolbar !== undefined && entry.toolbar !== 'auto') {
    next.toolbar = entry.toolbar
    const offset = entry.toolbarOffset === undefined ? TOOLBAR_OFFSET_DEFAULT : clampOffset(entry.toolbarOffset)
    if (offset !== TOOLBAR_OFFSET_DEFAULT) next.toolbarOffset = offset
  }
  return next
}

/** Toggle whether a camera's audio starts ON when the grid opens. */
export function withGridAudioInitial(entry: GridLocal, deviceId: number, on: boolean): GridLocal {
  const ids = new Set(entry.audioOnIds ?? [])
  if (on) ids.add(deviceId)
  else ids.delete(deviceId)
  return compact({ ...entry, audioOnIds: [...ids] })
}

/** Audio ON for every `deviceIds` camera, or OFF for all (the bar's quick
 *  mute/unmute-all). Replaces the existing set. */
export function withAllGridAudio(entry: GridLocal, deviceIds: readonly number[], on: boolean): GridLocal {
  return compact({ ...entry, audioOnIds: on ? [...new Set(deviceIds)] : [] })
}

/** Set the wall's stream tier. */
export function withGridQuality(entry: GridLocal, quality: StreamQuality): GridLocal {
  return compact({ ...entry, quality })
}

/** Set the wall's layout ('auto' is stored as absence). */
export function withGridLayout(entry: GridLocal, layout: GridLayout, orientation: Orientation = 'landscape'): GridLocal {
  if (orientation === 'portrait') return compact({ ...entry, layoutPortrait: layout })
  // Copy-on-write: an entry that has only a landscape pick is shared by both
  // orientations, so pin portrait to it before landscape moves.
  const pinned = entry.layoutPortrait === undefined && entry.layout !== undefined ? entry.layout : entry.layoutPortrait
  return compact({ ...entry, layout, ...(pinned !== undefined ? { layoutPortrait: pinned } : {}) })
}

/** Set the toolbar position ('auto' is stored as absence) and where along the
 *  side it sits (centred unless given; the centre is stored as absence too). */
export function withGridToolbar(
  entry: GridLocal,
  toolbar: ToolbarPosition,
  offset: number = TOOLBAR_OFFSET_DEFAULT,
): GridLocal {
  return compact({ ...entry, toolbar, toolbarOffset: offset })
}

/** The toolbar position on this device: the stored pick, or 'auto'. */
export function resolveGridToolbar(entry: GridLocal | undefined): ToolbarPosition {
  return entry?.toolbar ?? 'auto'
}

/** Where along its side the toolbar sits on this device: the dropped fraction,
 *  or the centre. */
export function resolveGridToolbarOffset(entry: GridLocal | undefined): number {
  return entry?.toolbarOffset ?? TOOLBAR_OFFSET_DEFAULT
}

/** The wall's effective layout on this device: the stored pick, or 'auto'. */
export function resolveGridLayout(entry: GridLocal | undefined, orientation: Orientation = 'landscape'): GridLayout {
  if (orientation === 'portrait') return entry?.layoutPortrait ?? entry?.layout ?? 'auto'
  return entry?.layout ?? 'auto'
}

/** The wall's effective tier: the stored pick, or the default. */
export function resolveGridQuality(entry: GridLocal | undefined): StreamQuality {
  return entry?.quality ?? GRID_QUALITY_DEFAULT
}

/** Apply one entry reducer to one grid id; an entry that says nothing is
 *  stored as absence. */
export function updateGridLocalEntry(
  doc: AppGridLocal,
  gridId: string,
  reduce: (entry: GridLocal) => GridLocal,
): AppGridLocal {
  const next = reduce(doc.byId[gridId] ?? EMPTY_GRID_LOCAL)
  const { [gridId]: _dropped, ...rest } = doc.byId
  return Object.keys(next).length === 0 ? { byId: rest } : { byId: { ...rest, [gridId]: next } }
}

// ── Parsing at the storage boundary ──────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** A stored layout: 'custom' or a column count; 'auto' is absence. */
function parseStoredLayout(value: unknown): GridLayout | null {
  if (value === 'custom') return 'custom'
  if (typeof value === 'number' && isGridLayout(value)) return Math.floor(value)
  return null
}

/** One stored entry, validated; null when nothing survives. A stored quality
 *  this build no longer has (the retired `medium`) is dropped → the default. */
export function parseGridLocalEntry(raw: unknown): GridLocal | null {
  if (!isRecord(raw)) return null
  const next: MutableGridLocal = {}
  if (Array.isArray(raw.audioOnIds)) {
    const ids = [...new Set(raw.audioOnIds.filter((n): n is number => typeof n === 'number'))]
    if (ids.length > 0) next.audioOnIds = ids
  }
  if (isStreamQuality(raw.quality)) next.quality = raw.quality
  const layout = parseStoredLayout(raw.layout)
  if (layout !== null) next.layout = layout
  const layoutPortrait = raw.layoutPortrait === 'auto' ? 'auto' : parseStoredLayout(raw.layoutPortrait)
  if (layoutPortrait !== null) next.layoutPortrait = layoutPortrait
  const toolbar = parseToolbarPosition(raw.toolbar)
  if (toolbar !== null && toolbar !== 'auto') {
    next.toolbar = toolbar
    const offset = parseToolbarOffset(raw.toolbarOffset)
    if (offset !== null && offset !== TOOLBAR_OFFSET_DEFAULT) next.toolbarOffset = offset
  }
  return Object.keys(next).length > 0 ? next : null
}

/** Parse persisted JSON. Never throws: corrupt storage degrades to empty. */
export function parseGridLocal(raw: string | null): AppGridLocal {
  if (!raw) return resetGridLocalEntry()
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return resetGridLocalEntry()
  }
  if (!isRecord(data) || !isRecord(data.byId)) return resetGridLocalEntry()
  const byId: Record<string, GridLocal> = {}
  for (const [gridId, value] of Object.entries(data.byId)) {
    const entry = parseGridLocalEntry(value)
    if (entry) byId[gridId] = entry
  }
  return { byId }
}

/** Move device-local entries to new grid ids (`oldId → newId`). An entry
 *  already stored under the new id wins; absent old ids are ignored. */
export function renameGridLocalIds(doc: AppGridLocal, renames: Readonly<Record<string, string>>): AppGridLocal {
  const byId: Record<string, GridLocal> = { ...doc.byId }
  for (const [from, to] of Object.entries(renames)) {
    const entry = byId[from]
    if (entry === undefined || from === to) continue
    delete byId[from]
    if (byId[to] === undefined) byId[to] = entry
  }
  return { byId }
}

// ── zustand store (glue) ─────────────────────────────────────────────────────

interface GridLocalState {
  readonly local: AppGridLocal
  readonly hydrated: boolean
  hydrate: () => Promise<void>
  /** Toggle whether a camera's audio starts ON when the grid opens. */
  setGridAudioInitial: (gridId: string, deviceId: number, on: boolean) => void
  /** Quick mute/unmute-all. */
  setAllGridAudio: (gridId: string, deviceIds: readonly number[], on: boolean) => void
  setGridQuality: (gridId: string, quality: StreamQuality) => void
  setGridLayout: (gridId: string, layout: GridLayout, orientation?: Orientation) => void
  setGridToolbar: (gridId: string, toolbar: ToolbarPosition, offset?: number) => void
  /** Re-read from disk — after `two-levels-migration.ts` moved layouts in. */
  reload: () => Promise<void>
}

function persist(local: AppGridLocal): void {
  void AsyncStorage.setItem(GRID_LOCAL_STORAGE_KEY, JSON.stringify(local)).catch((e: unknown) => {
    log.error('grids', 'grid-local persist failed', { error: e instanceof Error ? e.message : String(e) })
  })
}

/** Persist a grid-id rename into the stored document, then refresh the store. */
export async function renameStoredGridLocalIds(renames: Readonly<Record<string, string>>): Promise<void> {
  if (Object.keys(renames).length === 0) return
  const raw = await AsyncStorage.getItem(GRID_LOCAL_STORAGE_KEY)
  persist(renameGridLocalIds(parseGridLocal(raw), renames))
  await useGridLocalStore.getState().reload()
}

export const useGridLocalStore = create<GridLocalState>((set, get) => {
  const apply = (gridId: string, reduce: (entry: GridLocal) => GridLocal): void => {
    const local = updateGridLocalEntry(get().local, gridId, reduce)
    set({ local })
    persist(local)
  }
  return {
    local: resetGridLocalEntry(),
    hydrated: false,

    hydrate: async () => {
      if (get().hydrated) return
      try {
        await migrateDeviceLocalOnce()
        const raw = await AsyncStorage.getItem(GRID_LOCAL_STORAGE_KEY)
        set({ local: parseGridLocal(raw), hydrated: true })
      } catch (e) {
        log.error('grids', 'grid-local hydrate failed', { error: e instanceof Error ? e.message : String(e) })
        set({ hydrated: true })
      }
    },

    setGridAudioInitial: (gridId, deviceId, on) =>
      apply(gridId, (e) => withGridAudioInitial(e, deviceId, on)),
    setAllGridAudio: (gridId, deviceIds, on) => apply(gridId, (e) => withAllGridAudio(e, deviceIds, on)),
    setGridQuality: (gridId, quality) => apply(gridId, (e) => withGridQuality(e, quality)),
    setGridLayout: (gridId, layout, orientation) => apply(gridId, (e) => withGridLayout(e, layout, orientation)),
    setGridToolbar: (gridId, toolbar, offset) => apply(gridId, (e) => withGridToolbar(e, toolbar, offset)),
    reload: async () => {
      try {
        const raw = await AsyncStorage.getItem(GRID_LOCAL_STORAGE_KEY)
        set({ local: parseGridLocal(raw), hydrated: true })
      } catch (e) {
        log.error('grids', 'grid-local reload failed', { error: e instanceof Error ? e.message : String(e) })
      }
    },
  }
})
