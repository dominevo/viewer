/**
 * entry-seek — what became of the moment a camera page was opened at (`?at=`), pure (planning#1691).
 *
 * The hub snaps a moment beside footage onto it, so a `gap` before any picture means there is no recording there. Only the
 * ENTRY is judged: a gap met later, or where the person moved to since, stays where the person is.
 */
import type { PlaybackMode } from '@dominevo/ui-library/playback'

/** The camera and the moment (epoch ms) a page was opened at. */
export interface EntrySeek {
  readonly deviceId: number
  readonly atMs: number
}

export type EntrySeekStep = 'waiting' | 'landed' | 'empty'

export interface EntrySeekInput {
  readonly entryMs: number
  readonly embed: PlaybackMode
  /** Where the timeline is; `null` while the page has not taken the entry over yet. */
  readonly activeEpochMs: number | null
}

export function entrySeekStep({ entryMs, embed, activeEpochMs }: EntrySeekInput): EntrySeekStep {
  if (embed === 'playing' || embed === 'paused' || embed === 'ended') return 'landed'
  if (embed !== 'gap') return 'waiting'
  return activeEpochMs === null || activeEpochMs === entryMs ? 'empty' : 'landed'
}
