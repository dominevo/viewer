import type { StyleProp, ViewStyle } from 'react-native'
import { StyleSheet } from 'react-native'

import { scrollBottomPadding } from '../../navigation/bottom-nav-inset.js'

/** What lies over the bottom of a scroller besides the bottom bar. */
export interface ScreenScrollCover {
  /** px of the scroller under the software keyboard. */
  readonly overlap?: number
  /** Height of the fixed Save / Discard place; 0 with no bar. */
  readonly bar?: number
  /** iOS already insets the content for the keyboard (`automaticallyAdjustKeyboardInsets`). */
  readonly nativeKeyboard?: boolean
}

/**
 * The content style of a screen-level scroller: the caller's own style, with the bottom padding it
 * declared (`paddingBottom`, else `paddingVertical`, else `padding`, else 0) raised by the fixed bar
 * and by the LARGER of the bottom-bar `inset` and the keyboard's overlap: the bottom bar is under the
 * keyboard, so the two are never added. Outside AppSections, with no keyboard and no bar, the base
 * padding is all there is.
 */
export function screenScrollContentStyle(style: StyleProp<ViewStyle>, inset: number, { overlap = 0, bar = 0, nativeKeyboard = false }: ScreenScrollCover = {}): ViewStyle {
  const flat = StyleSheet.flatten(style) ?? {}
  const base = flat.paddingBottom ?? flat.paddingVertical ?? flat.padding ?? 0
  const under = nativeKeyboard ? Math.max(0, inset - overlap) : Math.max(inset, overlap)
  return { ...flat, paddingBottom: scrollBottomPadding(typeof base === 'number' ? base : 0, under) + bar }
}

/** The style keys that place a box among its neighbours; the rest is how it looks. */
const PLACING = new Set([
  'flex', 'flexGrow', 'flexShrink', 'flexBasis', 'alignSelf', 'aspectRatio', 'display', 'position', 'zIndex',
  'width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight',
  'top', 'right', 'bottom', 'left', 'start', 'end',
  'margin', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'marginStart', 'marginEnd', 'marginHorizontal', 'marginVertical',
])

/** A scroller's `style` in two: what places the box around it, and what stays on the scroll view. */
export function splitScrollStyle(style: StyleProp<ViewStyle>): { readonly outer: ViewStyle; readonly inner: ViewStyle } {
  const entries = Object.entries(StyleSheet.flatten(style) ?? {})
  return {
    outer: Object.fromEntries(entries.filter(([key]) => PLACING.has(key))),
    inner: Object.fromEntries(entries.filter(([key]) => !PLACING.has(key))),
  }
}
