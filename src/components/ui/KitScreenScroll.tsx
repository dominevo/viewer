import React from 'react'
import { ScrollView, type ScrollViewProps } from 'react-native'

import { useBottomNavInset } from '../../navigation/bottom-nav-inset.js'
import { screenScrollContentStyle } from './kit-screen-scroll-model.js'

export type KitScreenScrollProps = ScrollViewProps

/**
 * A screen-level ScrollView for an addon app. Under AppSections the floating bottom bar covers the
 * window's lower edge; this adds its inset to the content's bottom padding (merged with any
 * `contentContainerStyle` padding) so the last row can be reached. Outside it the padding is the
 * caller's own. Use it for every screen scroller instead of `ScrollView`.
 */
export function KitScreenScroll({ contentContainerStyle, ...rest }: KitScreenScrollProps): React.JSX.Element {
  const inset = useBottomNavInset()
  return <ScrollView {...rest} contentContainerStyle={screenScrollContentStyle(contentContainerStyle, inset)} />
}
