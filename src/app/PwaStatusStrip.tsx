/**
 * PwaStatusStrip — paints the band under the iOS status bar of the installed
 * web app with `colors.primary` (amber).
 *
 * iOS 26+ standalone ignores `theme-color`, and with `black-translucent`
 * `env(safe-area-inset-top)` can read 0 in JS (WebKit 301994), so the strip is
 * sized by the CSS `env()` itself, not by `useSafeAreaInsets()`. One fixed
 * element at the root covers every screen (home bar, login, camera detail).
 * Web only; it follows the in-app theme, which the static shell cannot.
 */
import React from 'react'
import { Platform } from 'react-native'
import { useTheme } from '../theme/theme-provider.js'

const STRIP_Z_INDEX = 2147483647

export function PwaStatusStrip() {
  const { colors } = useTheme()
  if (Platform.OS !== 'web') return null
  return React.createElement('div', {
    'data-testid': 'pwa-status-strip',
    'aria-hidden': true,
    style: {
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      height: 'env(safe-area-inset-top)',
      backgroundColor: colors.primary,
      zIndex: STRIP_Z_INDEX,
      pointerEvents: 'none',
    },
  })
}
