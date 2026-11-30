/**
 * aspect-of — the shape of a decoded picture, from its width and height.
 *
 * Pure, so the app (which reads the player's stream-debug sample) and the
 * browser embed (which reads the `<video>` element itself) believe the same
 * range: a decoder reporting 1x900 is a glitch, not a camera.
 */
import { DEFAULT_VIDEO_ASPECT } from '../components/camera/overlay/overlay-size.js'

/** Narrowest / widest aspect believed. */
export const MIN_ASPECT = 0.5
export const MAX_ASPECT = 4

/** width / height, or the 16:9 default when either is unknown or implausible. */
export function aspectOfSize(width: number | null | undefined, height: number | null | undefined): number {
  if (width === null || width === undefined || height === null || height === undefined) return DEFAULT_VIDEO_ASPECT
  if (!(width > 0) || !(height > 0)) return DEFAULT_VIDEO_ASPECT
  const aspect = width / height
  return aspect >= MIN_ASPECT && aspect <= MAX_ASPECT ? aspect : DEFAULT_VIDEO_ASPECT
}
