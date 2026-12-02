/**
 * media-watched — the pure rules of the watched marks and of the Continue
 * shelf: which entry a series keeps, which mark a level offers, how a season is
 * marked (the hub has no season call, so it is one mark per episode) and which
 * picture an episode without a still falls back to.
 */
import type { MediaContinueEntry, MediaItemSummary } from './media-model.js'

/**
 * One card per series: the entry whose progress was written last. A movie is
 * its own card. Newest first, at most `limit` (`Infinity` keeps them all).
 */
export function dedupeContinue(entries: readonly MediaContinueEntry[], limit = Number.POSITIVE_INFINITY): readonly MediaContinueEntry[] {
  const latest = new Map<string, MediaContinueEntry>()
  for (const entry of entries) {
    const key = entry.item.seriesId ?? entry.item.id
    const held = latest.get(key)
    if (held === undefined || entry.progress.updatedAt > held.progress.updatedAt) latest.set(key, entry)
  }
  return [...latest.values()].sort((a, b) => b.progress.updatedAt - a.progress.updatedAt).slice(0, limit)
}

export type WatchAction = 'watched' | 'unwatched'

/**
 * The marks a level offers from what it holds: nothing watched → "watched";
 * everything watched → "unwatched"; mixed → both. An empty level offers none.
 */
export function watchActions(watchedCount: number, total: number): readonly WatchAction[] {
  if (total <= 0) return []
  if (watchedCount <= 0) return ['watched']
  if (watchedCount >= total) return ['unwatched']
  return ['watched', 'unwatched']
}

export function isWatched(item: Pick<MediaItemSummary, 'progress'>): boolean {
  return item.progress?.watched === true
}

/** How many episodes a season marks in one go. */
export const SEASON_MARK_BATCH = 4

export type MarkFn = (itemId: string, watched: boolean) => Promise<unknown>

/**
 * Marks every episode of a season that is not already in the target state, in
 * small batches. Resolves with how many marks the hub did not answer (a failed
 * mark resolves null in the writer); the caller refreshes either way.
 */
export async function markSeason(
  episodes: readonly Pick<MediaItemSummary, 'id' | 'progress'>[],
  watched: boolean,
  mark: MarkFn,
  batch = SEASON_MARK_BATCH,
): Promise<number> {
  const todo = episodes.filter((e) => (e.progress?.watched === true) !== watched)
  let failed = 0
  for (let i = 0; i < todo.length; i += batch) {
    const results = await Promise.all(todo.slice(i, i + batch).map((e) => mark(e.id, watched)))
    failed += results.filter((r) => r === null).length
  }
  return failed
}

/**
 * The picture of an episode row: its own still, else the series poster, else
 * the series fanart. `null` when none exists.
 */
export function episodeThumbPath(
  episode: Pick<MediaItemSummary, 'posterPath'>,
  series: { readonly posterPath: string | null; readonly fanartPath: string | null } | null | undefined,
): string | null {
  return episode.posterPath ?? series?.fanartPath ?? series?.posterPath ?? null
}
