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
