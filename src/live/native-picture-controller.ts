/**
 * native-picture-controller: the app's half of a live picture it draws itself, under the player page (planning#1794).
 * It holds what the native view is to do, hears the view and the page, says the view's news to the page, and tells the
 * app the state while the picture is its own. Made once per player. No React.
 */
import type {
  LivePictureAspect,
  LivePictureInPicture,
  LivePictureIntent,
  LivePicturePresented,
  LivePictureServed,
  LivePictureHeard,
  LivePictureSound,
  LivePictureState,
  LivePictureViewRef,
} from '../../modules/live-picture/src/index'
import { log } from '../lib/logger.js'
import { PIP_CONFIRM_TIMEOUT_MS, type PipStartResult } from '../lib/pip-request.js'
import {
  hostPictureReport,
  type HostPictureNews,
  type HostPictureReport,
  type HostPictureWord,
  type PictureMessage,
  type PictureQuality,
} from './host-picture.js'
import { isDeniedWord } from './live-refusal-text.js'
import { LIVE_PICTURE_SCOPE, openNativePictureLine, type NativePictureOpening } from './native-picture-log.js'
import { openNativeSoundLine, type NativeSoundLine } from './native-sound-log.js'
import type { LiveSoundHold } from '../audio/live-sound-session.js'

/** A page that is up says at once who is to draw: one that has said nothing for so long does not know the words. */
export const PAGE_WANT_MS = 3_000

/** A word of the view, with the camera it is said of. */
export type OfCamera<T> = T & { readonly camera: number }

export interface NativePicturePorts {
  /** A word for the page, if there is one to take it. */
  readonly say: (word: HostPictureWord) => void
  /** The state of the picture, while it is the app's. */
  readonly state: (report: HostPictureReport) => void
  /** The first picture of an opening is on the screen. */
  readonly drawn: (served: 'high' | 'mid' | 'low' | null) => void
  /** Nothing of the picture is on the screen any more: a poster belongs there. */
  readonly hidden: () => void
  /** The page does not speak of the picture: it plays alone, and its states are the player's again. */
  readonly gaveUp: () => void
}

export interface NativePictureSnapshot {
  readonly camera: number
  /** There is a source: the view dials and draws. */
  readonly isOn: boolean
  /** Of the source that starts now. */
  readonly intent: LivePictureIntent
  /** The picture on the screen is the host's, and its state is the player's. */
  readonly isDrawing: boolean
  /**
   * The hub has opened the stream of this dial. Before that the view has asked already, and what it is told of the
   * sound reaches nobody: a shipped binary keeps it and never says it.
   */
  readonly isOpened: boolean
  /** The page says that nothing of the host's is to be heard. */
  readonly isPageMuted: boolean
  readonly quality: PictureQuality | null
  readonly hasEnded: boolean
}

export interface NativePictureStart {
  readonly camera: number
  /** The page opens on a recording or a clip: no picture of the host until it asks for one. */
  readonly opensInPage: boolean
  readonly intent: LivePictureIntent
}

export interface NativePictureController {
  readonly subscribe: (listener: () => void) => () => void
  readonly snapshot: () => NativePictureSnapshot
  connect(ports: NativePicturePorts): void
  attach(view: LivePictureViewRef | null): void
  /** Another camera, in the same player: a person asked for it. */
  camera(start: NativePictureStart): void
  page(message: PictureMessage): void
  pageReady(): void
  /** A new document loads in the web view. */
  pageLoading(): void
  /** The page is the hub's copy, of a version this side does not know: it plays alone, for the life of the player. */
  hubCopy(): void
  /** The page's process ended. The picture on the screen goes on; one the page was drawing is not brought up. */
  pageGone(): void
  heardState(said: OfCamera<LivePictureState>): void
  heardAspect(said: OfCamera<LivePictureAspect>): void
  heardServed(said: OfCamera<LivePictureServed>): void
  heardSound(said: OfCamera<LivePictureSound>): void
  /** When the camera was first heard after an unmute, or why it is not. */
  heardHeard(said: OfCamera<LivePictureHeard>): void
  heardPresented(said: OfCamera<LivePicturePresented>): void
  /** The view is to be heard, with the audio session that was asked for it. The returned call: no more. */
  sounds(hold: Pick<LiveSoundHold, 'ready'>): () => void
  /** The hub would not give a ticket or a channel: why the next end happens. */
  refused(word: string): void
  background(): void
  foreground(): void
  heardPip(said: LivePictureInPicture): void
  startPip(): Promise<PipStartResult>
  /** A person asks again. */
  retry(): void
  /** The network is back: an ended picture is asked for again, and wakes nothing. */
  reconnect(): void
  aspect(): LivePictureAspect | null
  dispose(): void
}

const servedProfile = (served: string | null): 'high' | 'mid' | 'low' | null =>
  served === 'high' || served === 'mid' || served === 'low' ? served : null

type Words = Partial<Record<HostPictureNews['type'], HostPictureNews>>

export function createNativePicture(start: NativePictureStart, now: () => number = Date.now): NativePictureController {
  const listeners = new Set<() => void>()
  let ports: NativePicturePorts | null = null
  let view: LivePictureViewRef | null = null
  let camera = start.camera
  let by: 'host' | 'page' = start.opensInPage ? 'page' : 'host'
  let isLetGo = start.opensInPage
  let intent = start.intent
  let isSuspended = false
  let isBackground = false
  let isDenied = false
  /** Why nothing of the app's picture is there at all. `null`: it may be. */
  let off: 'hub-copy' | 'silent-page' | null = null
  let wantTimer: ReturnType<typeof setTimeout> | undefined
  let isPageAsking = false
  let isPageMuted = false
  let quality: PictureQuality | null = null
  let seq = 0
  let words: Words = {}
  let lastRefusal: string | null = null
  let lastReport: string | null = null
  let served: 'high' | 'mid' | 'low' | null = null
  let isDrawn = false
  let isOpened = false
  let pipWaiter: ((result: PipStartResult) => void) | null = null
  let pipTimer: ReturnType<typeof setTimeout> | undefined
  let isPipOn = false
  let line: NativePictureOpening = openNativePictureLine(camera, now)
  let soundLine: NativeSoundLine | null = null

  const take = (): NativePictureSnapshot => ({
    camera,
    isOn: off === null && !isSuspended && !isDenied && !(by === 'page' && isLetGo),
    intent,
    isDrawing: off === null && by === 'host',
    isOpened,
    isPageMuted,
    quality,
    hasEnded: words['picture.state']?.type === 'picture.state' && words['picture.state'].state === 'ended',
  })
  let shot = take()

  /** Words of a source that is let go say nothing of the next one. */
  const forget = (): void => {
    words = {}
    lastReport = null
  }
  /** The state of the view as the player's, where it is the app's picture that is on the screen. */
  const report = (): void => {
    const said = words['picture.state']
    if (off !== null || by !== 'host' || said?.type !== 'picture.state') return
    const next = hostPictureReport(said)
    const key = JSON.stringify(next)
    if (key === lastReport) return
    lastReport = key
    ports?.state(next)
  }
  const changed = (): void => {
    const next = take()
    const keys = Object.keys(next) as (keyof NativePictureSnapshot)[]
    if (keys.every((key) => next[key] === shot[key])) return
    if (shot.isOn && !next.isOn) forget()
    shot = next
    for (const listener of [...listeners]) listener()
  }

  const tell = (news: HostPictureNews): void => {
    words = { ...words, [news.type]: news }
    ports?.say({ ...news, of: seq })
  }
  const sayAgain = (): void => {
    for (const news of Object.values(words)) ports?.say({ ...news, of: seq })
  }

  const settlePip = (result: PipStartResult): void => {
    clearTimeout(pipTimer)
    const waiter = pipWaiter
    pipWaiter = null
    waiter?.(result)
  }

  const suspend = (): void => {
    isSuspended = true
    line.close()
    changed()
    // A recording or a clip on the page is not the app's picture: no poster goes over it.
    if (off === null && by === 'host') ports?.hidden()
  }

  const opens = (next: LivePictureIntent): void => {
    intent = next
    isDrawn = false
    isOpened = false
    lastRefusal = null
    served = null
    forget()
    line.close()
    line = openNativePictureLine(camera, now)
  }

  const turnOff = (why: 'hub-copy' | 'silent-page'): void => {
    clearTimeout(wantTimer)
    if (off !== null) {
      if (why === 'hub-copy') off = why
      return
    }
    off = why
    log.warn(LIVE_PICTURE_SCOPE, 'the page plays alone: it does not speak of the app’s picture', { deviceId: camera, why })
    line.close()
    changed()
    ports?.gaveUp()
  }
  /** The picture may be the app's again. */
  const turnOn = (next: LivePictureIntent): void => {
    off = null
    if (!isSuspended && !isDenied) opens(next)
    changed()
  }
  /** Of a camera this player no longer shows: still on its way when the camera changed. */
  const isOfAnother = (said: { readonly camera: number }): boolean => said.camera !== camera || !shot.isOn

  return {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    snapshot: () => shot,
    connect: (next) => {
      ports = next
    },
    attach: (next) => {
      view = next
    },
    camera: (next) => {
      if (next.camera === camera) return
      camera = next.camera
      by = next.opensInPage ? 'page' : 'host'
      isLetGo = next.opensInPage
      isDenied = false
      isPageMuted = false
      quality = null
      opens(next.intent)
      changed()
    },
    page: (message) => {
      isPageAsking = true
      clearTimeout(wantTimer)
      if (message.deviceId !== camera) return
      if (off === 'hub-copy') return
      if (message.type === 'picture.pageShows') {
        if (by !== 'page' || isLetGo) return
        isLetGo = true
        return changed()
      }
      // Slow, not old: it speaks after all.
      if (off === 'silent-page') turnOn(message.intent)
      seq = message.seq
      quality = message.quality
      isPageMuted = message.by === 'page' || message.muted
      const wasOn = shot.isOn
      // The page drew in between: what it said of its picture is not said of this one.
      const isBack = by === 'page' && message.by === 'host'
      if (isBack) lastReport = null
      by = message.by
      if (by === 'host') {
        isLetGo = false
        // Nothing of the source is left: this want starts it, with its own intent.
        if (!wasOn && !isSuspended && !isDenied) opens(message.intent)
      }
      changed()
      sayAgain()
      if (isBack) report()
    },
    pageReady: () => {
      line.pageReady()
      clearTimeout(wantTimer)
      if (off === null && !isPageAsking) wantTimer = setTimeout(() => turnOff('silent-page'), PAGE_WANT_MS)
    },
    pageLoading: () => {
      isPageAsking = false
      clearTimeout(wantTimer)
      if (off === 'silent-page') turnOn('glance')
    },
    hubCopy: () => turnOff('hub-copy'),
    pageGone: () => {
      isPageAsking = false
      clearTimeout(wantTimer)
      // The page drew: that stands until the new page speaks, or live would show and dial under the rebuild.
      if (by === 'page') return
      const wasOn = shot.isOn
      by = 'host'
      isPageMuted = false
      isLetGo = false
      if (!wasOn && !isSuspended && !isDenied) opens('glance')
      changed()
    },
    heardState: (said) => {
      // Of a view that was let go, by us.
      if (said.state === 'ended' && said.reason === 'stopped') return
      if (isOfAnother(said)) return
      // Another dial, or none: the next one is opened anew.
      if (said.state === 'connecting' || said.state === 'reconnecting' || said.state === 'ended') isOpened = false
      // Whatever refused an earlier dial, this one brought a picture.
      if (said.state === 'playing') lastRefusal = null
      const reason = said.state === 'ended' ? (lastRefusal ?? said.reason) : null
      const news =
        said.state === 'ended'
          ? ({ type: 'picture.state', deviceId: camera, state: 'ended', reason: reason ?? said.reason } as const)
          : ({ type: 'picture.state', deviceId: camera, state: said.state } as const)
      tell(news)
      // Someone has had the camera woken or opened: a later dial is not a person's.
      if (said.state === 'waking' || said.state === 'playing') intent = 'glance'
      if (said.state === 'playing' && !isDrawn) {
        isDrawn = true
        line.firstPicture()
        ports?.drawn(served)
      }
      if (reason !== null) line.ended(reason)
      report()
      if (reason !== null && isDeniedWord(reason)) {
        // Nothing of a camera that may not be seen stays on the screen.
        isDenied = true
        changed()
        ports?.hidden()
        return
      }
      changed()
    },
    heardAspect: (said) => {
      if (!isOfAnother(said)) tell({ type: 'picture.aspect', deviceId: camera, width: said.width, height: said.height })
    },
    heardServed: (said) => {
      if (isOfAnother(said)) return
      served = servedProfile(said.served)
      // The first word of an opened stream.
      isOpened = true
      line.served(said.served)
      const { camera: deviceId, ...news } = said
      tell({ type: 'picture.served', deviceId, ...news })
      changed()
    },
    heardSound: (said) => {
      if (isOfAnother(said)) return
      soundLine?.hub(said.on, said.reason)
      tell({ type: 'picture.sound', deviceId: camera, on: said.on, reason: said.reason })
    },
    heardHeard: (said) => {
      if (!isOfAnother(said)) soundLine?.view(said)
    },
    sounds: (hold) => {
      soundLine?.close()
      const mine = openNativeSoundLine(camera, now)
      soundLine = mine
      void hold.ready.then(mine.session)
      return () => {
        mine.close()
        if (soundLine === mine) soundLine = null
      }
    },
    heardPresented: (said) => {
      if (isOfAnother(said)) return
      line.bridge(said.sentAtMs)
      const { camera: deviceId, ...news } = said
      tell({ type: 'picture.presented', deviceId, ...news })
    },
    refused: (word) => {
      lastRefusal = word
    },
    background: () => {
      isBackground = true
      if (!isPipOn) suspend()
    },
    foreground: () => {
      isBackground = false
      if (isPipOn) void view?.stopPictureInPicture()
      if (!isSuspended) return
      isSuspended = false
      opens('glance')
      changed()
    },
    heardPip: (said) => {
      if (said.state === 'restore') {
        void view?.pictureInPictureRestored(true)
        return
      }
      if (said.state === 'started') {
        // The view starts one by itself when the app is left, which today's player does not.
        if (pipWaiter === null) {
          void view?.stopPictureInPicture()
          return
        }
        isPipOn = true
        return settlePip('started')
      }
      isPipOn = false
      settlePip('unavailable')
      if (isBackground && !isSuspended) suspend()
    },
    startPip: () => {
      const asked = view
      if (asked === null || !shot.isOn) return Promise.resolve('unavailable')
      settlePip('unconfirmed')
      return new Promise<PipStartResult>((resolve) => {
        pipWaiter = resolve
        pipTimer = setTimeout(() => settlePip('unconfirmed'), PIP_CONFIRM_TIMEOUT_MS)
        void asked.startPictureInPicture()
      })
    },
    retry: () => {
      if (!shot.isOn) {
        if (!isDenied) return
        isDenied = false
        opens('play')
        return changed()
      }
      lastRefusal = null
      lastReport = null
      void view?.reopen('play')
    },
    reconnect: () => {
      if (!shot.isOn || !shot.hasEnded) return
      lastRefusal = null
      lastReport = null
      void view?.reopen('glance')
    },
    aspect: () => {
      const said = words['picture.aspect']
      return said?.type === 'picture.aspect' ? { width: said.width, height: said.height } : null
    },
    dispose: () => {
      clearTimeout(wantTimer)
      settlePip('unavailable')
      line.close()
      listeners.clear()
    },
  }
}
