/**
 * What Cameras puts in the Shell's places (planning#909). The one file of Cameras the Shell's side imports, from
 * `index.js` alone (`CAMERA_CONTRIBUTIONS` in `scripts/app-border/line.mjs`). An addon that carries Cameras makes the
 * same call when it loads.
 *
 * It runs at every start, so it stays light: what draws a contribution loads the first time it is drawn.
 */
import { lazy } from 'react'

import { contribute } from '../shell/contributions.js'
import { PLAYER_ENTRIES } from './player-sample-entries.js'

const CallScreen = lazy(async () => ({ default: (await import('../screens/CallScreen.js')).CallScreen }))
const OnDemandPlayer = lazy(async () => ({ default: (await import('../components/camera/OnDemandPlayerHost.js')).OnDemandPlayerHost }))

export function registerCameraContributions(): void {
  contribute({ callScreen: CallScreen, onDemandPlayer: OnDemandPlayer, playerSamples: PLAYER_ENTRIES })
}
