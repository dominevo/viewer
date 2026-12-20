/**
 * The rules the designer and its preview share with the native renderer (planning#1353). Each one is a TS twin of a
 * constant in the Swift sources (`WidgetContent.swift`, `WidgetDesign.swift`, `WidgetFormatting.swift`), and
 * `__tests__/widget-design-rules.spec.ts` reads those files and fails when the two drift. Pure — no React.
 */
import type { WidgetTap } from '@dominevo/types/client'
import { WIDGET_FAMILIES, type WidgetFamily, type WidgetTemplate } from './widget-templates.js'
import type { PaletteRoleId } from '../../theme/palette-roles.js'

/** `WidgetMulti.maxRows`: the most values a `multi` widget binds. */
export const MULTI_MAX_ROWS = 4

/** `WidgetFamilyName.multiRowLimit`: how many rows of a `multi` widget each family has room for. */
export const MULTI_ROW_LIMIT: Readonly<Record<WidgetFamily, number>> = {
  small: 3,
  medium: MULTI_MAX_ROWS,
  accessoryRectangular: 2,
  accessoryInline: 2,
  accessoryCorner: 2,
  accessoryCircular: 1,
}

/**
 * The families a template can be drawn in, in the switcher's order. A family that does not fit is not offered:
 * a camera picture has no room in an accessory, and a `multi` widget needs at least two rows.
 */
export function familiesFor(template: WidgetTemplate): readonly WidgetFamily[] {
  switch (template) {
    case 'camera-snapshot':
      return ['small', 'medium']
    case 'multi':
      return WIDGET_FAMILIES.filter((family) => MULTI_ROW_LIMIT[family] >= 2)
    default:
      return WIDGET_FAMILIES
  }
}

/** What a tap may do, per template: a camera picture opens the camera or the app; every value widget opens the device, acts, or opens the app. */
export function tapsFor(template: WidgetTemplate): readonly WidgetTap[] {
  return template === 'camera-snapshot' ? ['open-camera-live', 'open-app'] : ['open-device', 'primary-action', 'open-app']
}

/** The tap a template starts on. */
export function defaultTapFor(template: WidgetTemplate): WidgetTap {
  return template === 'camera-snapshot' ? 'open-camera-live' : 'open-device'
}

/** A template that draws no colour or icon of its own choosing (the picture is the content). */
export function templateHasLook(template: WidgetTemplate): boolean {
  return template !== 'camera-snapshot'
}

/** How many values a template binds: one, up to `MULTI_MAX_ROWS`, or the camera. */
export function maxBindingsFor(template: WidgetTemplate): number {
  return template === 'multi' ? MULTI_MAX_ROWS : 1
}

/**
 * The device types the picker can tell apart whose primary action the widget never runs from the Home Screen, each with
 * the tile `family` the hub gives it (`ControlGlyph.guardedFamilies` in Swift). The widget itself decides from the
 * hub's tile (`WidgetTapPlan.canRun`: runnable, nothing to confirm, no phone-only action); a guarded family is the
 * tile the hub marks guarded.
 */
export const OPENS_FAMILY_BY_DEVICE_TYPE: Readonly<Record<string, string>> = { lock: 'lock', 'alarm-panel': 'alarm' }

/** Guarded families that are covers told apart by role (gate, garage door): a device search item carries no role, so the preview cannot flag them. */
export const OPENS_FAMILIES_BY_ROLE: readonly string[] = ['gate', 'garage']

/** Device types whose primary action the widget never runs from the Home Screen: a tap opens the device. */
export const OPENS_DEVICE_TYPES: readonly string[] = Object.keys(OPENS_FAMILY_BY_DEVICE_TYPE)

/**
 * The units the renderer converts a reading to (`WidgetUnits.scales`). `Auto` — no unit — shows the device's own
 * display rule. A unit the renderer cannot convert for a quantity is shown as the hub sent it.
 */
export const WIDGET_UNITS: readonly string[] = [
  '°C', '°F', 'K',
  'W', 'kW', 'MW',
  'Wh', 'kWh', 'MWh',
  '%',
  'Pa', 'hPa', 'mbar', 'kPa', 'bar', 'psi', 'mmHg',
  'm', 'mm', 'cm', 'km', 'in', 'ft', 'mi',
]

/** Decimals: `null` is Auto (the device's display rule), else 0...`MAX_DECIMALS` (the schema allows 10; five is plenty on a widget). */
export const MAX_DECIMALS = 5

/**
 * The colours a design can be given, each a `style` the renderer resolves to a palette role (`WidgetStyle.paletteRole`):
 * a palette entry that is also a category word, or a tile category. The schema stores a palette ENTRY id (`colorRole`),
 * not a role name, so a role the renderer cannot reach from a stored value (danger on its own) is not offered.
 */
export interface WidgetColorChoice {
  readonly id: 'accent' | 'live' | 'info' | 'secured' | 'warning'
  /** The role the renderer paints it with (for a lock-like device `secured` is success while secured, danger otherwise). */
  readonly role: PaletteRoleId
  readonly style: { readonly colorRole?: 'live' | 'sensor' | 'lock'; readonly category?: 'light' }
}

const ACCENT: WidgetColorChoice = { id: 'accent', role: 'primary', style: {} }

export const WIDGET_COLOR_CHOICES: readonly WidgetColorChoice[] = [
  ACCENT,
  { id: 'live', role: 'live', style: { colorRole: 'live' } },
  { id: 'info', role: 'info', style: { colorRole: 'sensor' } },
  { id: 'secured', role: 'success', style: { colorRole: 'lock' } },
  { id: 'warning', role: 'warning', style: { category: 'light' } },
]

/** The choice a stored style stands for; an unknown stored value reads as the accent (what the renderer paints it with). */
export function colorChoiceOf(style: { readonly colorRole?: string; readonly category?: string } | undefined): WidgetColorChoice {
  const found = WIDGET_COLOR_CHOICES.find(
    (choice) => choice.style.colorRole === style?.colorRole && choice.style.category === style?.category,
  )
  return found ?? ACCENT
}
