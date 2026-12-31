/**
 * page-sound — the one owner of what this page's sound is, towards the phone
 * (planning#1771): opening a muted camera must not stop other apps' music.
 *
 * `navigator.audioSession.type` (W3C Audio Session, https://w3c.github.io/audio-session/ §3.1; WebKit, Safari 16.4:
 * https://webkit.org/blog/13966/webkit-features-in-safari-16-4/):
 *
 *   `ambient`          nothing here is meant to be heard, or only a highlight
 *                      tone, and no picture is in picture in picture. "Mixable
 *                      with other types of audio". On iOS WebKit maps it to
 *                      `AVAudioSessionCategoryAmbient`, which mixes with other
 *                      apps and is silenced by the ring switch (WebKit
 *                      `DOMAudioSession.cpp`, `AudioSessionIOS.mm`;
 *                      https://developer.apple.com/documentation/avfaudio/avaudiosession/category-swift.struct/ambient).
 *   `auto`             somebody listens, or the picture is in picture in
 *                      picture: the browser chooses from what plays, which is
 *                      what every page did before this owner, ring switch
 *                      included. A hidden page changes nothing.
 *   `play-and-record`  the microphone is open. The specification ends a capture
 *                      under any other stated type (§6.3), so it is set BEFORE
 *                      the microphone is asked for.
 *
 * Only a page in our app's own web view states anything: elsewhere the type
 * could apply to the whole tab. A web view without the interface (Android, iOS
 * before 16.4) is left as it is. WebKit ignores the statement in a frame that
 * may not use the microphone.
 *
 * That the type this page states is what stops other apps' sound on a phone is
 * a hypothesis, not yet seen on a device.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type SyntheticEvent } from 'react'
import { PIP_OPENING_HOOK } from '../../../src/lib/pip-request'
import { nativeHost } from './host-bridge'

export type PageSoundType = 'auto' | 'ambient' | 'play-and-record'

/** How long an announced picture in picture is waited for when the platform says nothing. */
const PIP_OPENING_MS = 5_000

/** The documented boundary: the part of `AudioSession` this page writes. */
export interface AudioSessionLike {
  type: string
}

export interface PageSoundHost {
  /** `null`: nothing is to be stated here. */
  readonly session: AudioSessionLike | null
  readonly isInPictureInPicture: () => boolean
}

export interface PageSound {
  /** Something on this page is meant to be heard, until the returned call. */
  readonly hear: () => () => void
  /** The microphone is (about to be) open. */
  readonly talk: (isOpen: boolean) => void
  /** A picture in picture is about to be asked for (`false`: it will not come). */
  readonly pipOpening: (isOpening: boolean) => void
  /** The platform said that a picture entered or left its window. */
  readonly presented: () => void
  /** Something on the page changed without saying so. */
  readonly refresh: () => void
}

export function createPageSound(host: PageSoundHost): PageSound {
  let heard = 0
  let isTalking = false
  let isPipOpening = false
  let pipTimer: ReturnType<typeof setTimeout> | undefined
  let hasRefused = false

  const wanted = (): PageSoundType => {
    if (isTalking) return 'play-and-record'
    return heard > 0 || isPipOpening || host.isInPictureInPicture() ? 'auto' : 'ambient'
  }
  const refresh = (): void => {
    const { session } = host
    if (session === null) return
    const next = wanted()
    try {
      if (session.type !== next) session.type = next
    } catch (err) {
      // The page goes on; said once, or every render would say it again.
      if (!hasRefused) console.warn('the page sound type was refused', err)
      hasRefused = true
    }
  }
  const pipOpening = (isOpening: boolean): void => {
    clearTimeout(pipTimer)
    isPipOpening = isOpening
    if (isOpening) pipTimer = setTimeout(() => pipOpening(false), PIP_OPENING_MS)
    refresh()
  }

  return {
    hear() {
      let isOver = false
      heard += 1
      refresh()
      return () => {
        if (isOver) return
        isOver = true
        heard -= 1
        refresh()
      }
    },
    talk(isOpen) {
      isTalking = isOpen
      refresh()
    },
    pipOpening,
    // The document says from here on whether a window is up.
    presented: () => pipOpening(false),
    refresh,
  }
}

function isAudioSession(value: unknown): value is AudioSessionLike {
  return typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string'
}

function inPictureInPicture(): boolean {
  // An element that left the page is still named for a moment.
  if (document.pictureInPictureElement?.isConnected === true) return true
  return [...document.querySelectorAll('video')].some((v) => v.webkitPresentationMode === 'picture-in-picture')
}

/** What a video says when its picture enters or leaves a window. These do not bubble, so they are caught on the way down. */
const PRESENTATION_EVENTS = ['webkitpresentationmodechanged', 'enterpictureinpicture', 'leavepictureinpicture']

/** The session of our app's own web view, or `null` anywhere else. */
function appAudioSession(): AudioSessionLike | null {
  if (nativeHost() === null) return null
  const session: unknown = Reflect.get(navigator, 'audioSession')
  return isAudioSession(session) ? session : null
}

function browserPageSound(): PageSound {
  const session = appAudioSession()
  const owner = createPageSound({ session, isInPictureInPicture: inPictureInPicture })
  if (session === null) return owner
  for (const name of PRESENTATION_EVENTS) document.addEventListener(name, () => owner.presented(), true)
  // The app says so before it asks for the window (`PIP_REQUEST_SCRIPT`).
  Reflect.set(window, PIP_OPENING_HOOK, owner.pipOpening)
  return owner
}

let shared: PageSound | null = null

export function pageSound(): PageSound {
  shared ??= browserPageSound()
  return shared
}

/** Test seam. */
export function resetPageSoundForTest(owner: PageSound | null): void {
  shared = owner
}

/**
 * For a view that may have sound. Mounted unheard it still states the page's
 * type, before anything on it plays. A layout effect: it runs before the
 * player's own effect unmutes its element.
 */
export function useHeardSound(isHeard: boolean): void {
  useLayoutEffect(() => {
    const owner = pageSound()
    owner.refresh()
    return isHeard ? owner.hear() : undefined
  }, [isHeard])
  // A window goes with its video and the document is not told. This runs after the element left.
  useEffect(() => () => pageSound().refresh(), [])
}

export interface ElementSoundHandlers {
  readonly onPlaying: (event: SyntheticEvent<HTMLMediaElement>) => void
  readonly onPause: (event: SyntheticEvent<HTMLMediaElement>) => void
  readonly onVolumeChange: (event: SyntheticEvent<HTMLMediaElement>) => void
  readonly onEmptied: (event: SyntheticEvent<HTMLMediaElement>) => void
  readonly onError: (event: SyntheticEvent<HTMLMediaElement>) => void
}

/** The same for an element the person drives: heard while it plays with sound. */
export function useElementSound(): ElementSoundHandlers {
  const [isHeard, setHeard] = useState(false)
  const failed = useRef(false)
  useHeardSound(isHeard)
  const read = useCallback((event: SyntheticEvent<HTMLMediaElement>): void => {
    const element = event.currentTarget
    if (event.type === 'error') failed.current = true
    if (event.type === 'playing') failed.current = false
    setHeard(!failed.current && event.type !== 'emptied' && !element.paused && !element.muted && element.volume > 0)
  }, [])
  return { onPlaying: read, onPause: read, onVolumeChange: read, onEmptied: read, onError: read }
}
