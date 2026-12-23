/**
 * The paint a kit `Switch` needs on the web only.
 *
 * The browser `Switch` paints a switched-on thumb from its own `activeThumbColor`, whose default is a teal no
 * theme has; `thumbColor` reaches only the switched-off thumb there. On iOS and Android `thumbColor` covers both
 * states and `activeThumbColor` is not a prop, so nothing is passed and the native switch is untouched.
 */
import type { ColorTokens } from '../../theme/tokens.js'

/** Spread onto a `Switch`: empty on iOS / Android. */
export interface SwitchWebThumb {
  readonly activeThumbColor?: string
}

/** The switched-on thumb is the raised layer, the colour the kit's switched-off thumb already is. */
export function switchWebThumb(colors: ColorTokens, os: string): SwitchWebThumb {
  return os === 'web' ? { activeThumbColor: colors.backgroundElevated } : {}
}
