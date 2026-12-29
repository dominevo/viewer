/**
 * state-report: what the page tells its host of the media player's state. The host knows three states, and gets with
 * them who tries again: this page, or nobody. Nobody wakes a sleeping camera but a person: a host that heard no word of
 * it would load the page again, and that opens the camera.
 *
 * That it has been long is said so that the person may choose another way for the picture. No way brings one from a
 * camera that sends none, or is switched off, so of that it is not said. Of a protocol that is switched off on the hub it
 * is said at once: waiting changes nothing about it.
 */
import type { LiveViewState } from '@dominevo/ui-library/media-player'

import type { PlayerStateMessage } from '../../../src/live/embed-player-messages'

export type PlayerStateReport = Omit<PlayerStateMessage, 'type'>

function offersAnother({ reason, isLong }: Extract<LiveViewState, { state: 'trying-again' }>): boolean {
  return reason === 'switched-off' || (isLong && reason !== 'no-source')
}

export function stateReportOf(state: LiveViewState): PlayerStateReport {
  switch (state.state) {
    case 'playing':
      return { state: 'playing' }
    case 'connecting':
      return { state: 'connecting', retry: 'page', ...(state.waitingFor === 'waking' ? { isWaking: true } : {}) }
    case 'trying-again':
      return { state: 'error', message: state.reason, retry: 'page', ...(offersAnother(state) ? { isLong: true } : {}) }
    case 'error':
      // A camera the hub does not know yet, or that the person may not see: the page asks again, seldom.
      return { state: 'error', message: state.reason, retry: state.reason === 'not-found' ? 'page' : 'never' }
  }
}
