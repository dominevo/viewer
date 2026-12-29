/**
 * tile-word: why a tile has no moving picture, as the word that `src/live/live-refusal-text.ts` has a sentence for.
 * `null`: there is nothing to say. A tile may be black for a moment, never for long without a reason.
 */
import type { LiveViewState } from '@dominevo/ui-library/media-player'
import type { Seat } from './wall-seats'

export function tileWord(state: LiveViewState | null, seat: Seat, isHubThere: boolean): string | null {
  if (seat.kind === 'none') return 'busy'
  if (state === null || (state.state !== 'trying-again' && state.state !== 'error')) return null
  // The hub answers this page, and lets it have no further connection.
  const isRefusedRoom = state.reason === 'no-connection' && seat.kind === 'link' && seat.at > 0 && isHubThere
  return isRefusedRoom ? 'busy' : state.reason
}
