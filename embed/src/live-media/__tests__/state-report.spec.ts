import type { LiveViewState } from '@dominevo/ui-library/media-player'
import { expect, it } from 'vitest'

import { stateReportOf } from '../state-report'

it.each<[LiveViewState, object]>([
  [{ state: 'playing' }, { state: 'playing' }],
  [{ state: 'connecting', waitingFor: 'waking' }, { state: 'connecting', retry: 'page', isWaking: true }],
  [{ state: 'connecting', waitingFor: null }, { state: 'connecting', retry: 'page' }],
  // The page asks again, seldom: the hub may only not know the camera yet.
  [{ state: 'error', reason: 'not-found', isFinal: false }, { state: 'error', message: 'not-found', retry: 'page' }],
  [
    { state: 'trying-again', reason: 'frozen', isLong: false },
    { state: 'error', message: 'frozen', retry: 'page' },
  ],
  [
    { state: 'trying-again', reason: 'busy', isLong: true },
    { state: 'error', message: 'busy', retry: 'page', isLong: true },
  ],
  // A camera that sends nothing, or is off: another protocol brings no picture either.
  [
    { state: 'trying-again', reason: 'no-source', isLong: true },
    { state: 'error', message: 'no-source', retry: 'page' },
  ],
  [{ state: 'error', reason: 'scope', isFinal: true }, { state: 'error', message: 'scope', retry: 'never' }],
  // Waiting changes nothing about a switch, so the way to the setting is there at once.
  [
    { state: 'trying-again', reason: 'switched-off', isLong: false },
    { state: 'error', message: 'switched-off', retry: 'page', isLong: true },
  ],
  // A sleeping camera is woken by a person. A host that loaded the page again would wake it by itself.
  [
    { state: 'error', reason: 'battery-asleep', isFinal: false },
    { state: 'error', message: 'battery-asleep', retry: 'never' },
  ],
])('tells the host who tries again: %o', (state, report) => {
  expect(stateReportOf(state)).toEqual(report)
})
