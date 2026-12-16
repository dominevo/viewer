/**
 * wall-spans-store — the tile sizes of the DERIVED walls (Favourites, a
 * location, a zone), kept per account (planning#1258).
 *
 * An own grid keeps its spans in `grid.options.spans`. A derived wall is not a
 * saved grid, so its sizes live here, keyed by the wall key
 * (`wall-grids.ts`: `favourites`, `zone:…`, `location:…`). Each value is the
 * same per-orientation document an own grid stores (`grid/wall-spans.ts`).
 *
 * ACCOUNT level, one cached copy per hub (`scopedStorageKey`), synced by
 * `account/account-settings-sync.ts` in `viewer.grids`.
 */
import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { onServerScopeChange, scopedStorageKey, whenServerScoped } from './server-scope.js'
import { resolveSpans, withSpans, type Orientation, type SpanMap, type StoredSpans } from '../grid/wall-spans.js'

/** Base key; an ACCOUNT setting, so one cached copy per hub. */
export const WALL_SPANS_STORAGE_KEY = 'dominevo.v2.wall-spans'

/** Wall key → stored spans. */
export type WallSpansDoc = Readonly<Record<string, StoredSpans>>

export const WALL_SPANS_DEFAULTS: WallSpansDoc = Object.freeze({})

/** Parse a stored blob: every wall keeps only what `resolveSpans` accepts. */
export function parseWallSpans(raw: unknown): WallSpansDoc {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return WALL_SPANS_DEFAULTS
  const out: Record<string, StoredSpans> = {}
  for (const [wallKey, value] of Object.entries(raw)) {
    const stored = withSpans(undefined, 'landscape', resolveSpans(value, 'landscape'))
    const both = withSpans(stored, 'portrait', resolveSpans(value, 'portrait'))
    if (both !== undefined) out[wallKey] = both
  }
  return out
}

/** The document with one wall's one orientation replaced (empty ⇒ the wall leaves). */
export function withWallSpans(doc: WallSpansDoc, wallKey: string, orientation: Orientation, spans: SpanMap): WallSpansDoc {
  const { [wallKey]: current, ...rest } = doc
  const next = withSpans(current, orientation, spans)
  return next === undefined ? rest : { ...rest, [wallKey]: next }
}

interface WallSpansState {
  readonly doc: WallSpansDoc
  readonly hydrated: boolean
  /** The hub `doc` belongs to; `null` before the first load. */
  readonly serverId: string | null
  hydrate: () => Promise<void>
  setSpans: (wallKey: string, orientation: Orientation, spans: SpanMap) => void
  /** Adopt a value from the account (validated here). */
  applyAccount: (raw: unknown) => void
}

function persist(serverId: string | null, doc: WallSpansDoc): void {
  if (serverId === null) return
  const key = scopedStorageKey(WALL_SPANS_STORAGE_KEY, serverId)
  const write = Object.keys(doc).length === 0 ? AsyncStorage.removeItem(key) : AsyncStorage.setItem(key, JSON.stringify(doc))
  void write.catch(() => {})
}

async function readScoped(serverId: string): Promise<WallSpansDoc> {
  try {
    const raw = await AsyncStorage.getItem(scopedStorageKey(WALL_SPANS_STORAGE_KEY, serverId))
    return raw ? parseWallSpans(JSON.parse(raw)) : WALL_SPANS_DEFAULTS
  } catch {
    return WALL_SPANS_DEFAULTS
  }
}

export const useWallSpansStore = create<WallSpansState>((set, get) => {
  const commit = (doc: WallSpansDoc): void => {
    set({ doc })
    persist(get().serverId, doc)
  }
  return {
    doc: WALL_SPANS_DEFAULTS,
    hydrated: false,
    serverId: null,
    hydrate: async () => {
      if (get().hydrated) return
      const serverId = await whenServerScoped()
      const doc = await readScoped(serverId)
      if (get().hydrated) return
      set({ doc, serverId, hydrated: true })
    },
    setSpans: (wallKey, orientation, spans) => commit(withWallSpans(get().doc, wallKey, orientation, spans)),
    applyAccount: (raw) => commit(parseWallSpans(raw)),
  }
})

onServerScopeChange((serverId) => {
  void readScoped(serverId).then((doc) => useWallSpansStore.setState({ doc, serverId, hydrated: true }))
})
