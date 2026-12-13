/**
 * wall-immersive — when the Wall tab drops the shell chrome.
 *
 * "Whatever goes away in landscape stays on the overlay": a phone held in
 * landscape is height-compact, and the camera detail already answers that with
 * `resolveDetailLayoutMode` (`fill`). The Wall asks the SAME helper rather than
 * a breakpoint of its own, so a phone turned sideways takes the same decision
 * on both screens, and a tablet or a wide web window (`wide`) keeps its header
 * and tab bar.
 *
 * Pure — no React, no I/O.
 */
import { resolveDetailLayoutMode } from '../screens/camera-detail/detail-layout.js'
import type { ViewportInput } from '../hooks/sidebar-rules.js'

/** True when the Wall is full screen: the operator asked for it, or the phone is in landscape. */
export function wallIsImmersive(input: ViewportInput & { readonly fullscreen: boolean }): boolean {
  return resolveDetailLayoutMode(input) === 'fill'
}

/** Why the Wall is full screen: the operator asked (`user`), or the phone is sideways (`rotation`). */
export type ImmersiveCause = 'rotation' | 'user'

export interface ImmersiveExitInput {
  readonly cause: ImmersiveCause
  /** The screen is unmounting (the operator left the Wall). */
  readonly leaving: boolean
  /** The wall is still full screen after this change (the cause merely switched). */
  readonly stillImmersive: boolean
}

/**
 * What happens to the app-wide orientation lock when full screen ends.
 * `restore` = the pre-existing leave behaviour (portrait lock on a phone). `none` = leave the rotation free:
 * full screen that ended BECAUSE the phone rotated back must not lock the app, or the next landscape is ignored.
 */
export function immersiveExitOrientation(input: ImmersiveExitInput): 'restore' | 'none' {
  if (input.leaving) return 'restore'
  if (input.stillImmersive) return 'none'
  return input.cause === 'user' ? 'restore' : 'none'
}

/** Side insets the wall box gives up in full screen, so no tile sits under a notch. */
export function immersiveSideInsets(
  immersive: boolean,
  insets: { readonly left: number; readonly right: number },
): { readonly left: number; readonly right: number } {
  return immersive ? { left: insets.left, right: insets.right } : { left: 0, right: 0 }
}
