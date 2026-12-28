/**
 * state-report: what the page tells its host of the media player's state. The host knows three states, and gets with
 * them who tries again: this page, or nobody. A sleeping camera is said without either, as the WebRTC player says it.
 *
 * That it has been long is said so that the person may choose another way for the picture. No way brings one from a
 * camera that sends none, or is switched off, so of that it is not said.
 */
import type { LiveViewState } from '@dominevo/ui-library/media-player'

import type { PlayerStateMessage } from '../../../src/live/embed-player-messages'

export type PlayerStateReport = Omit<PlayerStateMessage, 'type'>

export function stateReportOf(state: LiveViewState): PlayerStateReport {
  switch (state.state) {
    case 'playing':
      return { state: 'playing' }
    case 'connecting':
      return { state: 'connecting', retry: 'page' }
    case 'trying-again':
      return { state: 'error', message: state.reason, retry: 'page', ...(state.isLong && state.reason !== 'no-source' ? { isLong: true } : {}) }
    case 'error':
      return { state: 'error', message: state.reason, ...(state.isFinal ? { retry: 'never' } : {}) }
  }
}
