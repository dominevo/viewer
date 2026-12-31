/**
 * page-sound — the one owner of what this page's sound is, towards the phone
 * (planning#1771): opening a muted camera must not stop other apps' music.
 *
 * `navigator.audioSession.type` (W3C Audio Session, https://w3c.github.io/audio-session/ §3.1; WebKit, Safari 16.4:
 * https://webkit.org/blog/13966/webkit-features-in-safari-16-4/):
 *
 *   `ambient`          nothing here is meant to be heard, or only a highlight
 *                      tone. "Mixable with other types of audio". On iOS WebKit
 *                      maps it to `AVAudioSessionCategoryAmbient`, which mixes
 *                      with other apps and is silenced by the ring switch
 *                      (WebKit `DOMAudioSession.cpp`, `AudioSessionIOS.mm`;
 *                      https://developer.apple.com/documentation/avfaudio/avaudiosession/category-swift.struct/ambient).
 *   `auto`             somebody listens: the browser chooses from what plays,
 *                      which is what every page did before this owner, ring
 *                      switch included.
 *   `play-and-record`  the microphone is open. The specification ends a capture
 *                      under any other stated type (§6.3), so it is set BEFORE
 *                      the microphone is asked for.
 *
 * A browser without the interface (Android WebView, iOS before 16.4) is left as
 * it is. WebKit ignores the statement in a frame that may not use the
 * microphone.
 */
import { useCallback, useLayoutEffect, useRef, useState, type SyntheticEvent } from 'react'

export type PageSoundType = 'auto' | 'ambient' | 'play-and-record'

/** The documented boundary: the part of `AudioSession` this page writes. */
export interface AudioSessionLike {
  type: string
}

export interface PageSoundHost {
  /** `null`: the browser has no Audio Session interface. */
  readonly session: AudioSessionLike | null
  readonly isHidden: () => boolean
  readonly isInPictureInPicture: () => boolean
}

export interface PageSound {
  /** Something on this page is meant to be heard, until the returned call. */
  readonly hear: () => () => void
  /** The microphone is (about to be) open. */
  readonly talk: (isOpen: boolean) => void
  /** The page was hidden or shown, or a picture left the page. */
  readonly refresh: () => void
}

export function createPageSound(host: PageSoundHost): PageSound {
  let heard = 0
  let isTalking = false

  const wanted = (): PageSoundType => {
    if (isTalking) return 'play-and-record'
    // A hidden page is not heard, unless its picture is still on the screen.
    return heard > 0 && (!host.isHidden() || host.isInPictureInPicture()) ? 'auto' : 'ambient'
  }
  const refresh = (): void => {
    const { session } = host
    if (session === null) return
    const next = wanted()
    if (session.type !== next) session.type = next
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
    refresh,
  }
}

function isAudioSession(value: unknown): value is AudioSessionLike {
  return typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string'
}

function inPictureInPicture(): boolean {
  if (document.pictureInPictureElement) return true
  return [...document.querySelectorAll('video')].some((v) => v.webkitPresentationMode === 'picture-in-picture')
}

/** What can put a page's picture on or off the screen. Video events do not bubble, so they are caught on the way down. */
const SCREEN_EVENTS = ['visibilitychange', 'webkitpresentationmodechanged', 'enterpictureinpicture', 'leavepictureinpicture']

function browserPageSound(): PageSound {
  const session: unknown = Reflect.get(navigator, 'audioSession')
  const owner = createPageSound({
    session: isAudioSession(session) ? session : null,
    isHidden: () => document.visibilityState === 'hidden',
    isInPictureInPicture: inPictureInPicture,
  })
  for (const name of SCREEN_EVENTS) document.addEventListener(name, () => owner.refresh(), true)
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
