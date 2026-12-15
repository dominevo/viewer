import type { StyleProp, ViewStyle } from 'react-native'
import { StyleSheet } from 'react-native'

import { scrollBottomPadding } from '../../navigation/bottom-nav-inset.js'

/**
 * The content style of a screen-level scroller: the caller's own style, with the bottom padding it
 * declared (`paddingBottom`, else `paddingVertical`, else `padding`, else 0) raised by the
 * bottom-bar `inset`. Outside AppSections the inset is 0 and the base padding is all there is.
 */
export function screenScrollContentStyle(style: StyleProp<ViewStyle>, inset: number): ViewStyle {
  const flat = StyleSheet.flatten(style) ?? {}
  const base = flat.paddingBottom ?? flat.paddingVertical ?? flat.padding ?? 0
  return { ...flat, paddingBottom: scrollBottomPadding(typeof base === 'number' ? base : 0, inset) }
}
