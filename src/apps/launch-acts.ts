/**
 * launch-acts — what the person or a link did since the app started (planning#1685). The launch may move the Viewer to
 * the section it was left on only while nobody has done anything: a decision that comes late never takes the page away.
 *
 * Module state, read when the decision is made: a touch or a link must count at once, also before React renders again.
 */
import { Platform } from 'react-native'

export interface LaunchActs {
  /** Touches, wheel turns and keys. */
  readonly touches: number
  /** Links and notifications that opened a page of the app. */
  readonly links: number
}

let acts: LaunchActs = { touches: 0, links: 0 }
let asked = false

export const launchActs = (): LaunchActs => acts

export function noteTouch(): void {
  acts = { ...acts, touches: acts.touches + 1 }
}

export function noteLinkOpened(): void {
  acts = { ...acts, links: acts.links + 1 }
}

/** The cameras were ASKED for: `/cameras` is also where every launch starts, so the route alone does not say it. */
export function noteCamerasAsked(): void {
  asked = true
}

export const camerasAsked = (): boolean => asked

export function forgetCamerasAsked(): void {
  asked = false
}

/** What a browser does without a touch: scrolls with the wheel, uses the keys. Returns the stop. */
export function listenForWheelAndKeys(): () => void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return () => undefined
  window.addEventListener('wheel', noteTouch, { capture: true, passive: true })
  window.addEventListener('keydown', noteTouch, { capture: true, passive: true })
  return () => {
    window.removeEventListener('wheel', noteTouch, { capture: true })
    window.removeEventListener('keydown', noteTouch, { capture: true })
  }
}

/** Whether a page address names the cameras (a bookmark, a frame, a reload), under whatever mount the hub serves. `/settings/cameras` is another page. */
export function namesCameras(pathname: string): boolean {
  const segments = pathname.split('/').filter((segment) => segment !== '')
  return segments.at(-1) === 'cameras' && segments.at(-2) !== 'settings'
}
