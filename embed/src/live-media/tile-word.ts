/**
 * tile-word: why a tile has no moving picture, or a smaller one, as the word that `src/live/live-refusal-text.ts` or
 * `src/live/live-notes.ts` has a sentence for.
 * `null`: there is nothing to say. A tile may be black for a moment, never for long without a reason.
 */
import type { LiveViewState } from '@dominevo/ui-library/media-player'
import type { QualityNote, RecordedNote, SoundNote } from '../../../src/live/live-notes'
import { reasonWord } from './state-report'
import type { Seat } from './wall-seats'

/** What the page knows of the hub beside the state of the player. */
export interface HubKnown {
  readonly isThere: boolean
  readonly isOld: boolean
}

export function tileWord(
  state: LiveViewState | null,
  seat: Seat,
  hub: HubKnown,
  note: QualityNote | null,
  sound: SoundNote | null = null,
  recorded: RecordedNote | null = null,
): string | null {
  if (seat.kind === 'none') return 'busy'
  // It is what the person asked for last.
  if (recorded !== null) return recorded
  if (state?.state === 'playing') return sound === null || sound === 'sound-blocked' ? note : sound
  if (state === null || state.state === 'connecting') return null
  // The hub answers this page, and lets it have no further connection.
  const isRefusedRoom = state.reason === 'no-connection' && seat.kind === 'link' && seat.at > 0 && hub.isThere
  return isRefusedRoom ? 'busy' : reasonWord(state.reason, hub.isOld)
}
