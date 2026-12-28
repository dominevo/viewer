import type { LiveViewState } from '@dominevo/ui-library/media-player'
import { expect, it } from 'vitest'

import { stateReportOf } from '../state-report'

it.each<[LiveViewState, object]>([
  [{ state: 'playing' }, { state: 'playing' }],
  [{ state: 'connecting', waitingFor: 'waking' }, { state: 'connecting', retry: 'page' }],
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
  // A sleeping camera: the host does with it what it has always done.
  [{ state: 'error', reason: 'battery-asleep', isFinal: false }, { state: 'error', message: 'battery-asleep' }],
])('tells the host who tries again: %o', (state, report) => {
  expect(stateReportOf(state)).toEqual(report)
})
