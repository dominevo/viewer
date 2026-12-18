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
 * A TABLET never goes full screen by rotation, whatever the layout helper says
 * about its window: the frame stays until the operator taps the toggle, which
 * enters and exits, and the rotation stays free in both states (planning#1356).
 *
 * Pure — no React, no I/O.
 */
import { resolveDetailLayoutMode } from '../screens/camera-detail/detail-layout.js'
import { isTabletViewport, type ViewportInput } from '../hooks/sidebar-rules.js'

/**
 * The Wall's viewport: the shared one plus the device's own class. An iPad mini (744 pt) is under
 * the viewport rule's 768 pt floor, so only the idiom tells the Wall it is a tablet. Wall only —
 * every other layout keeps the viewport rule.
 */
export interface WallViewportInput extends ViewportInput {
  readonly tabletIdiom?: boolean
}

/** True when the Wall's device is a tablet: by its idiom, or by the app's one viewport rule. */
export function wallIsTablet(input: WallViewportInput): boolean {
  return input.tabletIdiom === true || isTabletViewport(input)
}

/** True when the Wall is full screen BECAUSE the device is turned sideways: a phone only, never a tablet. */
export function wallRotationImmersive(input: WallViewportInput): boolean {
  if (wallIsTablet(input)) return false
  return resolveDetailLayoutMode({ ...input, fullscreen: false }) === 'fill'
}

/** True when the Wall is full screen: the operator asked for it, or the phone is in landscape. */
export function wallIsImmersive(input: WallViewportInput & { readonly fullscreen: boolean }): boolean {
  return input.fullscreen || wallRotationImmersive(input)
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
