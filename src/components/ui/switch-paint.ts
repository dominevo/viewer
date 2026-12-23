/**
 * The paint every `Switch` of the viewer takes on the web, from one place.
 *
 * The browser `Switch` has its own defaults: a teal switched-on thumb and track that no theme has, and a
 * `thumbColor` that reaches only the switched-off thumb. So on the web the whole switch is named here: the accent
 * track, the border track when off, and ONE knob for on, off and disabled. The knob is `onPicture`, the ink that is
 * white in both themes: a knob in a theme's own raised layer melts into a dark card. A disabled switch keeps these
 * colours and reads as disabled through opacity: its row's own (`ToggleRow`), or, where the row does not dim, the
 * one a caller asks for here by passing `disabled`.
 *
 * On iOS and Android nothing is passed: `activeThumbColor` is not a prop there. A call site that colours its native
 * switch gives it the same light knob, `thumbColor={colors.onPicture}`, in both themes.
 */
import type { ColorTokens } from '../../theme/tokens.js'

/** The two tracks of a switch. */
export interface SwitchTrackPaint {
  readonly false: string
  readonly true: string
}

/** The opacity of a disabled switch whose row does not dim; a dimmed `DataListRow` uses the same value. */
export const SWITCH_DISABLED_OPACITY = 0.55

/** Layout-only style of a disabled switch. */
export interface SwitchDisabledStyle {
  readonly opacity: number
}

/** Spread onto a `Switch` AFTER its own colour props: empty on iOS / Android. */
export interface SwitchWebPaint {
  readonly trackColor?: SwitchTrackPaint
  readonly thumbColor?: string
  readonly activeThumbColor?: string
  readonly style?: SwitchDisabledStyle
}

/** `disabled`: pass it only where nothing around the switch already dims a disabled one. */
export function switchWebPaint(colors: ColorTokens, os: string, disabled = false): SwitchWebPaint {
  if (os !== 'web') return {}
  const paint = {
    trackColor: { false: colors.border, true: colors.primary },
    thumbColor: colors.onPicture,
    activeThumbColor: colors.onPicture,
  }
  return disabled ? { ...paint, style: { opacity: SWITCH_DISABLED_OPACITY } } : paint
}
