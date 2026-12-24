/** The Row's icon tile colours: the solid fill while the device is lit, the tone's colour otherwise. */
import type { DeviceTone } from '../hero/device-tone.js'
import { toneColor } from '../hero/hero-view.js'
import type { ColorTokens } from '../theme/tokens.js'

export interface TilePaint {
  readonly background: string
  readonly foreground: string
}

function litPaint(tone: DeviceTone, colors: ColorTokens): TilePaint | null {
  switch (tone) {
    case 'success':
      return { background: colors.successFill, foreground: colors.successOn }
    case 'warning':
      return { background: colors.warningFill, foreground: colors.warningOn }
    case 'danger':
      return { background: colors.dangerFill, foreground: colors.dangerOn }
    case 'info':
      return { background: colors.infoFill, foreground: colors.infoOn }
    case 'primary':
      return { background: colors.primaryToneFill, foreground: colors.primaryToneOn }
    case 'heat':
      return { background: colors.heatFill, foreground: colors.heatOn }
    case 'muted':
      return null
  }
}

export function tilePaint(input: { readonly tone: DeviceTone; readonly lit: boolean; readonly offline: boolean }, colors: ColorTokens): TilePaint {
  if (input.offline) return { background: colors.surfaceHover, foreground: colors.foregroundDisabled }
  const lit = input.lit ? litPaint(input.tone, colors) : null
  return lit ?? { background: colors.surfaceHover, foreground: toneColor(input.tone, colors) }
}
