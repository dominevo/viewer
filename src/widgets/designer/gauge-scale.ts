/**
 * A gauge's colour scale (planning#1412): the React Native twin of `WidgetGaugeScale` / `DrawGaugeScale` in the Swift
 * renderer (`modules/push-kit/ios/Core/WidgetInterpreter.swift`). Colours come only from the theme's palette roles, so
 * the preview blends the same stops the widget does.
 */
import { PALETTE_ROLES, paletteRoleColor, type PaletteRoleId } from '../../theme/palette-roles.js'
import type { ColorTokens } from '../../theme/tokens.js'

export const GAUGE_SCALE_ROLES = PALETTE_ROLES

export interface GaugeScale {
  /** `gradient` blends along the whole range; `value` is one solid colour read at the value's position. */
  readonly mode: 'gradient' | 'value'
  readonly from: PaletteRoleId
  readonly mid?: PaletteRoleId
  readonly to: PaletteRoleId
}

function channels(hex: string): readonly [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16)
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff]
}

/** `top` laid over `base` at `amount`, channel by channel and rounded like `PaletteColor.mixed`. */
function mix(base: string, top: string, amount: number): string {
  const from = channels(base)
  const to = channels(top)
  const hex = from.map((low, index) => Math.round((to[index] ?? 0) * amount + low * (1 - amount)).toString(16).padStart(2, '0'))
  return `#${hex.join('')}`
}

/** The scale's colour at `position` (0...1, clamped): `from` at 0, `mid` at 0.5 when there is one, `to` at 1. */
export function scaleColor(colors: ColorTokens, scale: GaugeScale, position: number): string {
  const t = Math.min(Math.max(position, 0), 1)
  const start = paletteRoleColor(colors, scale.from)
  const end = paletteRoleColor(colors, scale.to)
  if (scale.mid === undefined) return mix(start, end, t)
  const mid = paletteRoleColor(colors, scale.mid)
  return t <= 0.5 ? mix(start, mid, t * 2) : mix(mid, end, (t - 0.5) * 2)
}
