/**
 * entry-seek — what became of the moment a camera page was opened at (`?at=`), pure (planning#1691).
 *
 * The hub snaps a moment beside footage onto it, so a `gap` before any picture mostly means there is no recording there. It
 * is also what the hub answers when a segment could not be read, or while its index is built again: the page may only say
 * the recording is not available now. Only the ENTRY is judged: a gap met later, where the person moved to since, or an
 * instant carried from another camera stays where the person is.
 */
import type { PlaybackMode } from '@dominevo/ui-library/playback'

/** The camera and the moment (epoch ms) a page was opened at. */
export interface EntrySeek {
  readonly deviceId: number
  readonly atMs: number
}

/** `empty`: the player has nothing to show at that moment, for whatever reason. */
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
