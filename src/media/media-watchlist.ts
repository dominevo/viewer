/**
 * media-watchlist — the pure rules of "My list": which menu entry a poster
 * offers, how a toggle is applied to the cached answers (and undone when the
 * hub refuses it), when the cast row is drawn, and which facts the info sheet
 * lists. No React, no hub: the hooks and screens only wire these.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { formatDuration } from './media-progress.js'
import type { MediaCastMember, MediaItemDetails, MediaItemKind, MediaPerson } from './media-model.js'

export type WatchlistMenuEntry = 'add' | 'remove'

/** What a menu needs to put an item on the list or take it off. */
export interface WatchlistRef {
  readonly itemId: string
  readonly kind: MediaItemKind
  readonly on: boolean
}

/** The long-press entry for an item: series and movies only, an episode has none. */
export function watchlistMenuEntry(ref: Pick<WatchlistRef, 'kind' | 'on'>): WatchlistMenuEntry | null {
  if (ref.kind === 'episode') return null
  return ref.on ? 'remove' : 'add'
}

interface Listable {
  readonly id: string
  readonly kind: MediaItemKind
  readonly seriesId: string | null
  readonly watchlisted?: boolean
}

/** What a poster's menu toggles: the item itself, or the series of an episode (whose own state `series` carries). */
export function watchlistRefFor(item: Listable, series: { readonly watchlisted?: boolean } | undefined): WatchlistRef | null {
  if (item.kind === 'episode') {
    if (item.seriesId === null) return null
    return { itemId: item.seriesId, kind: 'series', on: series?.watchlisted === true }
  }
  return { itemId: item.id, kind: item.kind, on: item.watchlisted === true }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isListable(v: unknown): v is Record<string, unknown> & { readonly id: string } {
  return isRecord(v) && typeof v.id === 'string' && typeof v.kind === 'string'
}

/**
 * The cached answer with `itemId` stamped on or off. Reads the shapes the media
 * hooks cache (a row, a list of rows, a page, a continue entry); anything else
 * comes back untouched, the SAME reference so nothing re-renders.
 */
export function stampWatchlisted(data: unknown, itemId: string, on: boolean): unknown {
  if (Array.isArray(data)) {
    let changed = false
    const next = data.map((row: unknown) => {
      const stamped = stampWatchlisted(row, itemId, on)
      if (stamped !== row) changed = true
      return stamped
    })
    return changed ? next : data
  }
  if (!isRecord(data)) return data
  if (isListable(data)) {
    if (data.id !== itemId || data.watchlisted === on) return data
    return { ...data, watchlisted: on }
  }
  let out: Record<string, unknown> | null = null
  for (const key of ['items', 'item'] as const) {
    if (!(key in data)) continue
    const stamped = stampWatchlisted(data[key], itemId, on)
    if (stamped !== data[key]) out = { ...(out ?? data), [key]: stamped }
  }
  return out ?? data
}

/** The My list answer once `itemId` left it. */
export function dropFromWatchlist(data: unknown, itemId: string): unknown {
  if (!isRecord(data) || !Array.isArray(data.items)) return data
  const items = data.items.filter((row: unknown) => !(isListable(row) && row.id === itemId))
  if (items.length === data.items.length) return data
  const total = typeof data.total === 'number' ? Math.max(0, data.total - 1) : items.length
  return { ...data, items, total }
}

export interface WatchlistKeys {
  /** Every media read: the toggle is stamped on the ones that carry the item. */
  readonly all: QueryKey
  /** The My list answers: a removal drops the row at once. */
  readonly list: QueryKey
}

/**
 * Flip the list state optimistically, run the hub write, and undo the stamp
 * when the write fails. Resolves with the state the hub answered, or `null`
 * after a rollback. Every media answer is re-asked once the write settles.
 */
export async function toggleWatchlistOptimistically(
  client: QueryClient,
  keys: WatchlistKeys,
  itemId: string,
  on: boolean,
  write: () => Promise<boolean>,
): Promise<boolean | null> {
  await client.cancelQueries({ queryKey: keys.all })
  const snapshot = client.getQueriesData({ queryKey: keys.all })
  client.setQueriesData({ queryKey: keys.all }, (data: unknown) => stampWatchlisted(data, itemId, on))
  if (!on) client.setQueriesData({ queryKey: keys.list }, (data: unknown) => dropFromWatchlist(data, itemId))
  try {
    return await write()
  } catch {
    for (const [key, data] of snapshot) client.setQueryData(key, data)
    return null
  } finally {
    void client.invalidateQueries({ queryKey: keys.all })
  }
}

/** The cast row is drawn only when the hub knows a cast. */
export function castRowVisible(details: MediaItemDetails | null | undefined): boolean {
  return details !== null && details !== undefined && details.cast.length > 0
}

/** Up to two letters for a round photo without a picture. */
export function castInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter((w) => w.length > 0)
  if (words.length === 0) return ''
  const first = words[0]!
  const last = words.length > 1 ? words[words.length - 1]! : ''
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase()
}

export type DetailFactKey = 'genres' | 'runtime' | 'certification' | 'creators' | 'directors' | 'writers'

export interface DetailFact {
  readonly key: DetailFactKey
  readonly value: string
}

function names(people: readonly MediaPerson[]): string {
  return people.map((p) => p.name).join(', ')
}

/** The facts the info sheet lists, in order; an empty one is not listed. */
export function detailFacts(details: MediaItemDetails | null | undefined): readonly DetailFact[] {
  if (details === null || details === undefined) return []
  const all: readonly DetailFact[] = [
    { key: 'genres', value: details.genres.join(', ') },
    { key: 'runtime', value: details.runtimeMinutes !== null && details.runtimeMinutes > 0 ? formatDuration(details.runtimeMinutes * 60_000) : '' },
    { key: 'certification', value: details.certification ?? '' },
    { key: 'creators', value: names(details.creators) },
    { key: 'directors', value: names(details.directors) },
    { key: 'writers', value: names(details.writers) },
  ]
  return all.filter((f) => f.value.trim().length > 0)
}

export type { MediaCastMember }
