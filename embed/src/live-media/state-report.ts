/**
 * state-report: what the page tells its host of the media player's state. The host knows three states, and gets with
 * them who tries again: this page, or nobody. Nobody wakes a sleeping camera but a person: a host that heard no word of
 * it would load the page again, and that opens the camera.
 *
 * That it has been long is said so that the person may choose another way for the picture. No way brings one from a
 * camera that sends none, or is switched off, so of that it is not said. Of a protocol that is switched off on the hub, or
 * that the hub is too old for, it is said at once: waiting changes nothing about it.
 */
import type { LiveViewState } from '@dominevo/ui-library/media-player'

import type { PlayerStateMessage } from '../../../src/live/embed-player-messages'
import type { ViewEnd } from './use-live-transport'

export type PlayerStateReport = Omit<PlayerStateMessage, 'type'>

type TryingAgain = Extract<LiveViewState, { state: 'trying-again' }>

/** The player knows that it got no ticket. That the hub is too old to give one, its host found out. */
export const reasonWord = (reason: string, isHubOld: boolean): string =>
  isHubOld && reason === 'ticket-refused' ? 'old-hub' : reason

function offersAnother({ isLong }: TryingAgain, word: string): boolean {
  return word === 'switched-off' || word === 'old-hub' || (isLong && word !== 'no-source')
}

/** A view that can have no picture this way. Nothing to try again: what helps is the person's to do. */
export const endReportOf = (message: ViewEnd): PlayerStateReport => ({ state: 'error', message, retry: 'never', isLong: true })

export function stateReportOf(state: LiveViewState, isHubOld = false): PlayerStateReport {
  switch (state.state) {
    case 'playing':
      return { state: 'playing' }
    case 'connecting':
      return { state: 'connecting', retry: 'page', ...(state.waitingFor === 'waking' ? { isWaking: true } : {}) }
    case 'trying-again': {
      const message = reasonWord(state.reason, isHubOld)
      return { state: 'error', message, retry: 'page', ...(offersAnother(state, message) ? { isLong: true } : {}) }
    }
    case 'error':
      // A camera the hub does not know yet, or that the person may not see: the page asks again, seldom.
      return { state: 'error', message: state.reason, retry: state.reason === 'not-found' ? 'page' : 'never' }
  }
}
