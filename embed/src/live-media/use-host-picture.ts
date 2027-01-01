/**
 * useHostPicture: one player's hold on the picture the host draws (planning#1794): the place where the host's words
 * arrive, what it is asked for, and the page made to let it through. Off, nothing here does anything.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { HOST_PICTURE_GLOBAL, type PictureMessage } from '../../../src/live/host-picture'
import {
  createHostPicture,
  type HostPictureController,
  type HostPictureHears,
  type HostPicturePerson,
  type HostPictureSnapshot,
} from './host-picture-controller'
import type { MediaTalks } from './media-talks'
import { handoffView } from './picture-handoff'

export interface HostPictureOptions extends Omit<HostPicturePerson, 'isAsked'> {
  /** The host draws this camera's live picture. Read once: it holds for the life of the player. */
  readonly isOn: boolean
  readonly deviceId: number
  readonly opensInPage: boolean
  /** The host's picture can be heard. Read once, as `isOn`. */
  readonly hasHostSound: boolean
  readonly isAsked: boolean
  /** Another number: the picture is asked for again. */
  readonly reconnectSignal: number
  readonly post: (message: PictureMessage) => void
}

export interface HostPictureHold {
  /** `null`: off. */
  readonly controller: HostPictureController | null
  /** The page is to let the host's picture through. */
  readonly isTransparent: boolean
  /** The shape of the picture that is there, where it is the host's and it has said. */
  readonly aspect: number | null
  /** Nothing that follows the picture is to be drawn: the host's stands still. */
  readonly isStill: boolean
  /** What the page is to be heard as. */
  readonly pageMuted: (muted: boolean) => boolean
  /** The page's element, while its picture is the one that is seen. */
  readonly pageElement: <T>(element: T | null) => T | null
  /** To be told what the host says. */
  readonly listen: (hears: HostPictureHears) => void
}

const OFF: HostPictureSnapshot = { phase: 'page', aspect: null, isMoving: true, isPressed: false }
const unheard = (): (() => void) => () => undefined
const off = (): HostPictureSnapshot => OFF

/** html, body and the root of the page are painted by the style sheet. */
function clearPage(): () => void {
  const painted = [document.documentElement, document.body, document.getElementById('root')]
  for (const element of painted) element?.style.setProperty('background', 'transparent')
  return () => {
    for (const element of painted) element?.style.removeProperty('background')
  }
}

export function useHostPicture(options: HostPictureOptions): HostPictureHold {
  const { isOn, deviceId, opensInPage, hasHostSound, muted, quality, isAsked, reconnectSignal, post } = options
  const [controller] = useState(() =>
    isOn ? createHostPicture({ deviceId, opensInPage, hasHostSound, post, now: () => Date.now() }) : null,
  )
  const shot = useSyncExternalStore(controller?.subscribe ?? unheard, controller?.snapshot ?? off)
  const view = handoffView(shot.phase)
  const isTransparent = controller !== null && view.isTransparent
  // Stable for the life of the player: the page's command surface is made once.
  const [held] = useState(
    (): Pick<HostPictureHold, 'pageMuted' | 'pageElement' | 'listen'> => ({
      pageMuted: (isMuted) => isMuted || (controller !== null && !handoffView(controller.snapshot().phase).isPageHeard),
      pageElement: (element) => {
        if (controller === null) return element
        const { phase } = controller.snapshot()
        return phase === 'page' || phase === 'to-host' ? element : null
      },
      listen: (hears) => controller?.listen(hears),
    }),
  )

  // Before the host is asked for anything, there is a place for its words.
  useLayoutEffect(() => {
    if (controller === null) return undefined
    const receiver = { say: controller.say }
    Reflect.set(window, HOST_PICTURE_GLOBAL, receiver)
    return () => {
      if (Reflect.get(window, HOST_PICTURE_GLOBAL) === receiver) Reflect.deleteProperty(window, HOST_PICTURE_GLOBAL)
      controller.dispose()
    }
  }, [controller])
  useLayoutEffect(() => (isTransparent ? clearPage() : undefined), [isTransparent])
  useEffect(() => controller?.person({ muted, quality, isAsked }), [controller, muted, quality, isAsked])
  const signal = useRef(reconnectSignal)
  useEffect(() => {
    if (signal.current === reconnectSignal) return
    signal.current = reconnectSignal
    controller?.again()
  }, [controller, reconnectSignal])

  return {
    ...held,
    controller,
    isTransparent,
    aspect: isTransparent ? shot.aspect : null,
    isStill: isTransparent && !shot.isMoving,
  }
}

/** A talk needs the page's own player: its picture is made for as long as the talk lasts. */
export function useHostPictureTalk(
  controller: HostPictureController | null,
  talks: Pick<MediaTalks, 'state' | 'subscribe'>,
): void {
  useEffect(() => {
    if (controller === null) return undefined
    const read = (): void => {
      const isTalking = talks.state().activeId !== null
      if (isTalking) controller.pressed()
      controller.talking(isTalking)
    }
    read()
    return talks.subscribe(read)
  }, [controller, talks])
}
