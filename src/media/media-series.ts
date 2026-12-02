/**
 * media-series — the pure choices of a series page: which season opens first
 * and what the main button plays.
 */
import type { MediaContinueEntry, MediaItemSummary, MediaSeason } from './media-model.js'

/**
 * The season the page opens on: the one holding the episode in progress, else
 * the first with something left to watch, else the first. `null` with no seasons.
 */
export function initialSeason(seasons: readonly MediaSeason[], resuming: Pick<MediaItemSummary, 'seasonNumber'> | null): number | null {
  if (seasons.length === 0) return null
  const ordered = [...seasons].sort((a, b) => a.seasonNumber - b.seasonNumber)
  if (resuming?.seasonNumber !== null && resuming?.seasonNumber !== undefined) {
    const held = ordered.find((s) => s.seasonNumber === resuming.seasonNumber)
    if (held !== undefined) return held.seasonNumber
  }
  const open = ordered.find((s) => s.watchedCount < s.episodeCount)
  return (open ?? ordered[0]!).seasonNumber
}

/** The caller's episode in progress for one series, when the continue row has one. */
export function resumingEpisode(entries: readonly MediaContinueEntry[], seriesId: string): MediaContinueEntry | null {
  return entries.find((e) => e.item.kind === 'episode' && e.item.seriesId === seriesId) ?? null
}

/** The `?season=` of the series route: a whole number from 0, else `null`. */
export function parseSeasonParam(raw: string | undefined): number | null {
  if (raw === undefined || !/^\d+$/.test(raw)) return null
  return Number.parseInt(raw, 10)
}

/**
 * The season a series page opens on: the requested one when the series has it
 * (a Continue card of one of its episodes), else the usual choice.
 */
export function openingSeason(
  seasons: readonly MediaSeason[],
  requested: number | null,
  resuming: Pick<MediaItemSummary, 'seasonNumber'> | null,
): number | null {
  if (requested !== null && seasons.some((s) => s.seasonNumber === requested)) return requested
  return initialSeason(seasons, resuming)
}
