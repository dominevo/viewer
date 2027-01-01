/**
 * last-camera — which camera the person has not closed, as a pure rule. The Cameras entry of the bar goes back to it
 * (`cameras-press.ts`). Only backing out, or the entry itself pressed on a camera, forgets it.
 *
 * Pure — no React, no storage.
 */

/** AsyncStorage key for the remembered camera. */
export const LAST_CAMERA_STORAGE_KEY = '@dominevo/v2/last-camera'

/** What a navigation does to the remembered camera. */
export type LastCameraEffect =
  | { readonly kind: 'remember'; readonly deviceId: number }
  /**
   * Leave it alone. Navigating AWAY from a camera — to Grids, to Settings —
   * is not the operator saying they are done with it, and treating it as such
   * is what made "press Cameras and come back to where I was" impossible: the
   * value was gone before the second press.
   */
  | { readonly kind: 'keep' }
  | { readonly kind: 'clear' }

/** The single-stream route, and the only shape that is remembered. */
const CAMERA_ROUTE = /^\/camera\/(\d+)$/

/**
 * Remember a single stream, clear anything else.
 *
 * A non-numeric id is a route this app never produces, so it clears rather than
 * remembering something that cannot be opened.
 */
export function lastCameraEffectFor(pathname: string): LastCameraEffect {
  const match = CAMERA_ROUTE.exec(pathname)
  if (match === null) {
    // A path that LOOKS like a camera but does not parse (`/camera/abc`,
    // `/camera/1/edit`) still clears: an id that names no camera is worse
    // than nothing remembered.
    //
    // Any OTHER page keeps. Clearing is a deliberate gesture now — backing
    // out, or pressing Cameras while already on a camera — never a side effect
    // of going somewhere else, which is what made returning to the camera you
    // never closed impossible. See `LastCameraEffect.keep`.
    return pathname === '/camera' || pathname.startsWith('/camera/')
      ? { kind: 'clear' }
      : { kind: 'keep' }
  }
  const deviceId = Number(match[1])
  return Number.isSafeInteger(deviceId) && deviceId > 0
    ? { kind: 'remember', deviceId }
    : { kind: 'clear' }
}

/** The route for a device id — one spelling for every caller. */
export function cameraRoute(deviceId: number): string {
  return `/camera/${deviceId}`
}
