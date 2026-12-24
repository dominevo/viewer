/**
 * The semantic palette roles of the app (planning#1353): the names the native renderer's `PaletteRole` knows
 * (`modules/push-kit/ios/Core/PaletteCategory.swift`) minus the favourite star and `heat`, which is a device's own tone
 * and not a colour a person picks. Each one is a key of `ColorTokens`.
 * One list, so the swatch picker, the widget preview and the specs that pin them against the Swift renderer name
 * the same roles.
 */
import type { ColorTokens } from './tokens.js'

export const PALETTE_ROLES = ['primary', 'success', 'warning', 'danger', 'info', 'live'] as const
export type PaletteRoleId = (typeof PALETTE_ROLES)[number]

/** The theme colour of a role. */
export function paletteRoleColor(colors: ColorTokens, role: PaletteRoleId): string {
  switch (role) {
    case 'primary':
      return colors.primary
    case 'success':
      return colors.success
    case 'warning':
      return colors.warning
    case 'danger':
      return colors.danger
    case 'info':
      return colors.info
    case 'live':
      return colors.live
  }
}
