/**
 * ready-view-placement — where the camera page wants the ready live view (planning#1368).
 *
 * The page's own styles, not numbers measured from them: the box may grow under a pinch, the side drawer narrows it and
 * the zoom moves the picture, all on the UI thread. The host gives the same style objects to its own views, so the two
 * move in the same frame. Only the box's corner is measured, and only where the layout decides it.
 */
import type { ComponentProps } from 'react'
import type Animated from 'react-native-reanimated'
import type { ViewStyle } from 'react-native'

export type AnimatedViewStyle = ComponentProps<typeof Animated.View>['style']

export interface ReadyViewPlacement {
  /** The picture's box. */
  readonly box: AnimatedViewStyle
  /** Its corner, in the camera page; `null` where the box is already placed by its own style (the whole window). */
  readonly at: { readonly left: number; readonly top: number } | null
  /** The player's size in the box. */
  readonly cover: ViewStyle
  /** The pinch. */
  readonly zoom: AnimatedViewStyle
}

export function samePlace(a: ReadyViewPlacement['at'], b: ReadyViewPlacement['at']): boolean {
  return a === b || (a !== null && b !== null && a.left === b.left && a.top === b.top)
}
