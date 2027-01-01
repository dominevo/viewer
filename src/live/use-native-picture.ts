/**
 * use-native-picture: one player's live picture drawn by the app itself, under the player page (planning#1794). Where
 * this is off (no module, another protocol, a tile) it does nothing and the player is as it was.
 */
import { createElement, useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactElement } from 'react'
import { AppState, type StyleProp, type ViewStyle } from 'react-native'

import type { System } from '@dominevo/sdk'
import { liveSoundSession, type LiveSoundHold } from '../audio/live-sound-session.js'
import { hostPictureScript, type HostPictureReport } from './host-picture.js'
import { nativeLivePicture, nativePlaysSound } from './native-live-picture.js'
import {
  createNativePicture,
  type NativePictureController,
  type NativePictureSnapshot,
} from './native-picture-controller.js'
import { NativePictureLayer } from './NativePictureLayer.js'
import type { WebrtcTarget } from './signaling-types.js'

export interface NativePictureInput {
  /** The live protocol of this view is the hub's own, and it is a camera's player. */
  readonly isWanted: boolean
  readonly deviceId: number
  readonly opensInPage: boolean
  readonly address: string | null
  readonly muted: boolean
  readonly target: WebrtcTarget
  readonly isWakeUsed: () => boolean
  readonly getSystem: () => Pick<System, 'trpcClient'> | null
  readonly inject: (script: string) => void
  readonly onState: (report: HostPictureReport) => void
  readonly onDrawn: (served: 'high' | 'mid' | 'low' | null) => void
  readonly onHidden: () => void
  readonly onGaveUp: () => void
  /** The web view loads the hub's copy of the page, not the one in this app. */
  readonly isHubCopy: boolean
  readonly style?: StyleProp<ViewStyle>
}

export interface NativePicture {
  /** `null`: off. */
  readonly controller: NativePictureController | null
  /** The view can be heard as well. Where not, the page's own player takes over while the camera is heard. */
  readonly hasSound: boolean
  /** The view, to be drawn under the page. */
  readonly layer: ReactElement | null
  /** The picture on the screen is the app's, and its state is the player's. */
  readonly isDrawing: boolean
}

const OFF: NativePictureSnapshot = {
  camera: 0, isOn: false, intent: 'glance', isDrawing: false, isOpened: false, isPageMuted: false, quality: null, hasEnded: false,
}
const unheard = (): (() => void) => () => undefined
const off = (): NativePictureSnapshot => OFF

const qualityOf = (target: WebrtcTarget): 'auto' | 'high' | 'mid' | 'low' => {
  const profile = target.kind === 'adaptive' ? null : target.profile
  return profile === 'high' || profile === 'mid' || profile === 'low' ? profile : 'auto'
}

export function useNativePicture(input: NativePictureInput): NativePicture {
  const { deviceId, opensInPage, isWakeUsed } = input
  const [held] = useState(() => {
    const View = input.isWanted ? nativeLivePicture() : null
    if (View === null) return null
    const intent = isWakeUsed() ? 'glance' : 'play'
    return { View, hasSound: nativePlaysSound(), controller: createNativePicture({ camera: deviceId, opensInPage, intent }) }
  })
  const controller = held?.controller ?? null
  const seen = useSyncExternalStore(controller?.subscribe ?? unheard, controller?.snapshot ?? off)

  useLayoutEffect(() => {
    controller?.connect({
      say: (word) => input.inject(hostPictureScript(word)),
      state: input.onState,
      drawn: input.onDrawn,
      hidden: input.onHidden,
      gaveUp: input.onGaveUp,
    })
  })
  useLayoutEffect(() => {
    if (input.isHubCopy) controller?.hubCopy()
  }, [controller, input.isHubCopy])
  // Before the page is told of the camera: its new player asks for this one at once.
  useLayoutEffect(() => {
    // A camera changed in this player was chosen by a person.
    controller?.camera({ camera: deviceId, opensInPage, intent: 'play' })
    // Only another camera is another opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller, deviceId])

  useEffect(() => {
    if (controller === null) return undefined
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') controller.background()
      else if (next === 'active') controller.foreground()
    })
    return () => {
      sub.remove()
      controller.dispose()
    }
  }, [controller])

  // The view may sound only once the player has the app's claim on the audio and the phone's session was asked for it:
  // in the category the app starts with, a phone on silent plays nothing (planning#1368). Both go back after the view
  // was muted, and nothing changes before sound is wanted (planning#1771).
  const hasSound = held?.hasSound ?? false
  const wantsSound = hasSound && seen.isOn && !seen.hasEnded && !seen.isPageMuted && !input.muted
  const [hold, setHold] = useState<LiveSoundHold | null>(null)
  useEffect(() => {
    if (!wantsSound) return undefined
    const mine = liveSoundSession.hold()
    let isOver = false
    void mine.ready.then(() => {
      if (!isOver) setHold(mine)
    })
    return () => {
      isOver = true
      mine.release()
      setHold(null)
    }
  }, [wantsSound])
  // Another camera in this player is heard with the same session, and has its own line in the log.
  useEffect(
    () => (hold === null || !seen.isOpened ? undefined : controller?.sounds(hold)),
    [hold, controller, seen.camera, seen.isOpened],
  )

  const layer =
    held === null
      ? null
      : createElement(NativePictureLayer, {
          View: held.View,
          controller: held.controller,
          seen,
          address: input.address,
          // Only of an open stream: between the view's own ask and the hub's answer an unmute is lost.
          muted: !(wantsSound && seen.isOpened && hold !== null),
          quality: seen.quality ?? qualityOf(input.target),
          getSystem: input.getSystem,
          style: input.style,
        })
  return { controller, hasSound, layer, isDrawing: seen.isDrawing }
}
