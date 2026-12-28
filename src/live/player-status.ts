/**
 * player-status: a state message of the page, as the player's hosts keep it. The same for the app's web view and for
 * the browser's iframe.
 */
import type { PlayerStateMessage } from './embed-player-messages.js'
import { isDeniedWord, liveRefusalText } from './live-refusal-text.js'
import type { PlayerStatus } from './live-view-types.js'

export function playerStatusOf(
  { state, message, retry, isLong }: PlayerStateMessage,
  t: (key: string) => string,
): PlayerStatus {
  return {
    state,
    ...(state === 'error' && message !== undefined ? { reason: liveRefusalText(t, message) } : {}),
    ...(retry === undefined ? {} : { retry }),
    ...(state === 'error' && message !== undefined && isDeniedWord(message) ? { isDenied: true } : {}),
    ...(state === 'error' && isLong === true ? { offersProtocol: true } : {}),
  }
}
