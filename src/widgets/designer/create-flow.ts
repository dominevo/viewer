/**
 * The widget creation flow as pure rules (planning#1412): where a widget lives, what it can show there, the formats
 * (families) of a place, the variants of a type, and the four steps with their "n / 4" pill. The twins of the Swift
 * `WidgetPlace` and the family lists are pinned by `widget-design-rules.spec.ts`. Pure — no React.
 */
import type { WidgetSizeClass } from '@dominevo/types'
import { HUB_SCHEMA_ACCEPTS_NEW_VARIANTS } from './schema-gate.js'

/** The size classes the designer draws, in the order a format select lists them. */
export const WIDGET_FAMILIES = ['small', 'medium', 'accessoryCircular', 'accessoryRectangular', 'accessoryInline', 'accessoryCorner'] as const satisfies readonly WidgetSizeClass[]

export type WidgetFamily = (typeof WIDGET_FAMILIES)[number]

/** `WidgetPlace` in Swift: where a design is shown, chosen first. A design carries every format of its place. */
export const WIDGET_PLACES = ['home', 'lock', 'watch'] as const

export type WidgetPlace = (typeof WIDGET_PLACES)[number]

/** What a widget shows, as the operator names it. */
export const WIDGET_TYPES = ['value', 'gauge', 'line', 'control', 'camera', 'list'] as const

export type WidgetType = (typeof WIDGET_TYPES)[number]

/** The formats of each place: the Home Screen sizes, the lock-screen accessories, the watch faces (round first). */
export const FAMILIES_OF_PLACE: Readonly<Record<WidgetPlace, readonly WidgetFamily[]>> = {
  home: ['small', 'medium'],
  lock: ['accessoryCircular', 'accessoryRectangular', 'accessoryInline'],
  watch: ['accessoryCircular', 'accessoryRectangular', 'accessoryInline', 'accessoryCorner'],
}

/** A camera picture has no room in an accessory: only the Home Screen offers it. */
export function typesFor(place: WidgetPlace): readonly WidgetType[] {
  return place === 'home' ? WIDGET_TYPES : WIDGET_TYPES.filter((type) => type !== 'camera')
}

/** The formats a design of `place` carries (a type's tree exists in every one, falling back to a simple one on a round face). */
export function formatsOf(place: WidgetPlace): readonly WidgetFamily[] {
  return FAMILIES_OF_PLACE[place]
}

/** The format the preview opens on. */
export function defaultFormat(place: WidgetPlace): WidgetFamily {
  return FAMILIES_OF_PLACE[place][0] ?? 'small'
}

/** A face too small for rows, a bar or a chart: it draws the simple variant of the type (`WatchDesignList.roundLegible`). */
export function isRoundFamily(family: WidgetFamily): boolean {
  return family === 'accessoryCircular' || family === 'accessoryCorner'
}

export interface VariantDef {
  readonly id: string
  /** Offered only while the hub's schema accepts the new vocabulary (`schema-gate.ts`). */
  readonly needsSchema: boolean
}

/** The variants of a type, the first being the one a new widget starts on. */
export const WIDGET_VARIANTS = {
  value: [{ id: 'number', needsSchema: false }, { id: 'trend', needsSchema: true }],
  gauge: [
    { id: 'arc', needsSchema: false },
    { id: 'bar', needsSchema: false },
    { id: 'full', needsSchema: true },
    { id: 'zones', needsSchema: true },
  ],
  line: [
    { id: 'line', needsSchema: false },
    { id: 'area', needsSchema: true },
    { id: 'extremes', needsSchema: true },
    { id: 'bars', needsSchema: true },
  ],
  control: [{ id: 'state', needsSchema: false }],
  camera: [{ id: 'picture', needsSchema: false }],
  list: [{ id: 'rows', needsSchema: false }, { id: 'grid', needsSchema: false }],
} as const satisfies Readonly<Record<WidgetType, readonly VariantDef[]>>

export type WidgetVariant = (typeof WIDGET_VARIANTS)[WidgetType][number]['id']

/** The variants offered for `type`; the ones the hub schema may refuse are left out unless `accepts`. */
export function variantsFor(type: WidgetType, accepts: boolean = HUB_SCHEMA_ACCEPTS_NEW_VARIANTS): readonly WidgetVariant[] {
  const all: readonly VariantDef[] = WIDGET_VARIANTS[type]
  return all.filter((variant) => accepts || !variant.needsSchema).map((variant) => variant.id as WidgetVariant)
}

/** The variant a new widget of `type` starts on. */
export function defaultVariant(type: WidgetType): WidgetVariant {
  return WIDGET_VARIANTS[type][0].id
}

/** Whether `variant` belongs to `type` (a stored design is read back through this). */
export function isVariantOf(type: WidgetType, variant: string): variant is WidgetVariant {
  return WIDGET_VARIANTS[type].some((v) => v.id === variant)
}

/** How many places a value is picked for: one value, the camera, or up to four rows. */
export const LIST_MAX_ROWS = 4

export const CREATE_STEPS = ['where', 'what', 'value', 'final'] as const

export type CreateStep = (typeof CREATE_STEPS)[number]

/** The "n / 4" of the header pill. */
export function stepPill(step: CreateStep): { readonly index: number; readonly total: number } {
  return { index: CREATE_STEPS.indexOf(step) + 1, total: CREATE_STEPS.length }
}

/** Tapping an option advances; the last step has no next. */
export function nextStep(step: CreateStep): CreateStep {
  return CREATE_STEPS[Math.min(CREATE_STEPS.indexOf(step) + 1, CREATE_STEPS.length - 1)] ?? 'final'
}

/** Back leaves the flow from the first step (`null`), else goes one step back; the choices stay in the draft. */
export function previousStep(step: CreateStep): CreateStep | null {
  const index = CREATE_STEPS.indexOf(step)
  return index <= 0 ? null : (CREATE_STEPS[index - 1] ?? null)
}
