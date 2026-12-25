/**
 * GlassPanel — the MENU material on a box of its own: a card whose background
 * is the same `GlassSurface` (the `menu` variant) the anchored menus draw. Every floating panel that is not a sheet — a menu, a popover, a
 * tooltip — is this one material, so a status popover never reads as a
 * different kind of object from the menu beside it (operator, 2026-10-21).
 *
 * `style` is LAYOUT (position, size, padding, gap); the look is the glass's:
 * dense, so colour passes and shapes do not (operator, 2026-12-25; opaque from
 * 2026-11-27 until then). The fallbacks are the surface's own: blur before
 * iOS 26 and on the web, nearly opaque on Android, opaque with a border under
 * Reduce Transparency.
 *
 * The panel does not clip, or it would cut its own shadow: a child that scrolls
 * takes the panel's radius itself.
 */
import React from 'react'
import { View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native'
import { MENU } from '../../theme/tokens.js'
import { GlassSurface } from './GlassSurface.js'

export interface GlassPanelProps
  extends Pick<
    ViewProps,
    'testID' | 'pointerEvents' | 'onLayout' | 'accessibilityRole' | 'accessibilityLiveRegion' | 'accessibilityLabel'
  > {
  readonly children?: React.ReactNode
  /** Layout only: position, size, padding, gap. */
  readonly style?: StyleProp<ViewStyle>
  /** Corner radius; defaults to the menus' `MENU.radius`. */
  readonly radius?: number
}

/** The glass layer itself, for a container that is not a plain View (an animated menu card). */
export function MenuGlassFill({ radius = MENU.radius }: { readonly radius?: number }): React.JSX.Element {
  return <GlassSurface fill radius={radius} variant="menu" shadow testID="menu-glass" pointerEvents="none" />
}

export function GlassPanel({ children, style, radius = MENU.radius, ...rest }: GlassPanelProps): React.JSX.Element {
  return (
    <View {...rest} style={style}>
      <MenuGlassFill radius={radius} />
      {children}
    </View>
  )
}
