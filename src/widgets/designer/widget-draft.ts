/**
 * The designer's local draft (planning#1412): what the create flow edits, and the two-way mapping to the `WidgetDesign`
 * v2 document: sources plus one tree per format. A new draft has one format (planning#1653); one saved with several keeps
 * them all through an edit. A design always carries its `place` (a design without one is
 * dropped, there is no migration). Pure — no React.
 *
 * A design is read back from the raw record with its own checks and written as a loose record.
 */
import { isIconKey, type WidgetTap } from '@dominevo/types/client'
import type { IconKey } from '@dominevo/types'
import type { PickedValue } from '../../components/device-value-picker/device-value-picker-model.js'
import { PALETTE_ROLES, type PaletteRoleId } from '../../theme/palette-roles.js'
import {
  FAMILIES_OF_PLACE,
  WIDGET_FAMILIES,
  WIDGET_PLACES,
  defaultVariant,
  formatsOf,
  isRoundFamily,
  isVariantOf,
  type WidgetFamily,
  type WidgetPlace,
  type WidgetType,
  type WidgetVariant,
} from './create-flow.js'
import { hasRowRoom, mostValues, stylesFor, typesFor } from './slot-styles.js'
import {
  MAX_DECIMALS,
  MULTI_MAX_ROWS,
  WIDGET_COLOR_CHOICES,
  colorChoiceOf,
  defaultTapFor,
  tapsFor,
  typeHasLook,
  type WidgetColorChoice,
} from './widget-design-rules.js'
import { LACKS_TODAY, WHOLE_RING_BIND, firstOfKind, hasBindEnding, hasGate, kindsOf, titleOfTrees, unitsOfTrees, variantTrees, type TreeNode, type Trees } from './widget-variant-trees.js'

/** The caption's length, so a row never wraps a widget. */
export const LABEL_MAX = 24

/** The title of a grid or a list, as long as its name may be. */
export const TITLE_MAX = 64

/** The windows a trend or a chart looks back over. */
export const TREND_WINDOWS = ['15m', '1h', '3h', '24h'] as const

export type TrendWindow = (typeof TREND_WINDOWS)[number]

export const DEFAULT_TREND_WINDOW: TrendWindow = '3h'

/** A gauge has at most two thresholds (three zones). */
export const MAX_ZONE_THRESHOLDS = 2

export interface DraftBinding {
  readonly key: string
  readonly deviceId: number
  readonly cap?: string
  readonly path?: string
  /** The caption of a list row. */
  readonly label?: string
}

/** One end of a gauge, or one threshold of its zones, as typed: a number in the display unit, or a device value. */
export type DraftRangeEnd =
  | { readonly kind: 'fixed'; readonly text: string }
  | { readonly kind: 'device'; readonly binding: DraftBinding | null }
  /** The lowest or highest the gauge's own value had today, by the hub's day. */
  | { readonly kind: 'today'; readonly of: DayExtreme }

export type DayExtreme = 'min' | 'max'

/** The colour of a gauge: the single look colour (today), or a scale between palette roles. */
export type DraftScale =
  | { readonly mode: 'single' }
  | { readonly mode: 'gradient' | 'value'; readonly from: PaletteRoleId; readonly mid: PaletteRoleId | null; readonly to: PaletteRoleId }

export const SINGLE_SCALE: DraftScale = { mode: 'single' }

export const RING_FILLS = ['value', 'all'] as const

export type RingFill = (typeof RING_FILLS)[number]

/** Only the open arc has the choice. */
export function coloursWholeRing(draft: Pick<WidgetDraft, 'type' | 'variant' | 'ringFill'>): boolean {
  return draft.type === 'gauge' && draft.variant === 'arc' && draft.ringFill === 'all'
}

/** Whether the day's minimum and maximum are written under the value: a plain number only, the other styles have their own row. */
export function writesToday(draft: Pick<WidgetDraft, 'type' | 'variant' | 'showToday'>): boolean {
  return draft.type === 'value' && draft.variant === 'number' && draft.showToday
}

/** Both ends are the value's own extremes of the day: the hub answers them with the value. */
const TODAY_RANGE = { min: { kind: 'today', of: 'min' }, max: { kind: 'today', of: 'max' } } as const

/** The roles a scale starts on when the operator picks one. */
export const DEFAULT_SCALE_ROLES = { from: 'success', to: 'danger' } as const satisfies Readonly<Record<string, PaletteRoleId>>

export interface WidgetDraft {
  readonly id: string
  readonly name: string
  /** Written over a grid or a list, where there is room; empty for none. No other type has one. */
  readonly title: string
  readonly place: WidgetPlace
  /** The formats of the place the design is for: one, or several for a widget saved before planning#1653. */
  readonly families: readonly WidgetFamily[]
  readonly type: WidgetType
  readonly variant: WidgetVariant
  readonly bindings: readonly DraftBinding[]
  readonly color: WidgetColorChoice['id']
  /** `null`: the type's own icon. */
  readonly icon: IconKey | null
  /** `null` is Auto: the device's display rule. */
  readonly unit: string | null
  /** `null` is Auto: the device's display rule. */
  readonly precision: number | null
  /** The unit is written beside the value. */
  readonly showUnit: boolean
  /** The unit is written beside the range ends of a gauge. One switch sets both; only a widget saved before planning#1653 has them apart. */
  readonly showRangeUnit: boolean
  /** The unit is written in a trend's change though not beside the value: only in a Home Screen widget saved before planning#1653. */
  readonly showTrendUnit: boolean
  readonly rangeMin: DraftRangeEnd
  readonly rangeMax: DraftRangeEnd
  /** The thresholds of the zones variant (1 or 2); empty for every other variant. */
  readonly zones: readonly DraftRangeEnd[]
  readonly trendWindow: TrendWindow
  readonly scale: DraftScale
  /** The arc is filled up to the value, or coloured all along with the value marked on it. */
  readonly ringFill: RingFill
  /** A plain value writes the lowest and highest it had today under it. */
  readonly showToday: boolean
  readonly tap: WidgetTap
}

/** A source as written: loose, so a field the installed schema does not know yet (`trendWindow`, `range.zones`) fits. */
export interface RecordSource {
  readonly key: string
  readonly kind: string
  readonly [prop: string]: unknown
}

/** The design as it is written: the v2 document with its place. */
export interface WidgetDesignRecord {
  readonly version: 2
  readonly id: string
  readonly name: string
  readonly place: WidgetPlace
  readonly families: readonly WidgetFamily[]
  readonly sources: readonly RecordSource[]
  readonly style?: Readonly<Record<string, unknown>>
  readonly sizes: Trees
  readonly tap: WidgetTap
}

const MAIN_KEY = 'main'
const LIST_KEYS = ['a', 'b', 'c', 'd'] as const
const ZONE_KEYS = ['z0', 'z1'] as const
const EMPTY_FIXED: DraftRangeEnd = { kind: 'fixed', text: '' }

export function newDraft(id: string, place: WidgetPlace = 'home', type: WidgetType = 'value'): WidgetDraft {
  return {
    id,
    name: '',
    title: '',
    place,
    families: FAMILIES_OF_PLACE[place].slice(0, 1),
    type,
    variant: defaultVariant(type),
    bindings: [],
    color: 'accent',
    icon: null,
    unit: null,
    precision: null,
    showUnit: false,
    showRangeUnit: false,
    showTrendUnit: false,
    rangeMin: EMPTY_FIXED,
    rangeMax: EMPTY_FIXED,
    zones: [],
    trendWindow: DEFAULT_TREND_WINDOW,
    scale: SINGLE_SCALE,
    ringFill: 'value',
    showToday: false,
    tap: defaultTapFor(type),
  }
}

/** A new id for a design: unique inside a list. */
export function newDesignId(existing: readonly string[], random: () => number = Math.random): string {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const id = `w${Math.floor(random() * 0xffffffff).toString(36)}`
    if (!existing.includes(id)) return id
  }
  return `w${String(existing.length)}-${String(Date.now())}`
}

export function bindingOf(picked: PickedValue, label?: string): DraftBinding {
  return {
    key: MAIN_KEY,
    deviceId: picked.deviceId,
    ...(picked.cap !== undefined ? { cap: picked.cap } : {}),
    ...(picked.path !== undefined ? { path: picked.path } : {}),
    ...(label !== undefined && label !== '' ? { label } : {}),
  }
}

export function pickedOf(binding: DraftBinding): PickedValue {
  return {
    deviceId: binding.deviceId,
    ...(binding.cap !== undefined ? { cap: binding.cap } : {}),
    ...(binding.path !== undefined ? { path: binding.path } : {}),
  }
}

/** The plain value a widget becomes in a slot its type is not for: its first value, written the same way, without the caption only a row of a list stores. A camera has none. */
function asValue(draft: WidgetDraft): WidgetDraft {
  const fresh = withType(draft, 'value')
  if (draft.type === 'camera' || draft.type === 'value') return fresh
  const bindings = draft.bindings.slice(0, 1).map(({ label: _caption, ...value }) => value)
  return { ...fresh, bindings, unit: draft.unit, precision: draft.precision, showUnit: draft.showUnit }
}

/**
 * A draft in another slot. The type stays where the slot has it, else the first value stays as a plain one; the style stays
 * where the slot has it, else the slot's first. A title goes when it would cost a value; then the values past the ones the
 * slot draws go, the last first.
 */
export function withSlot(draft: WidgetDraft, place: WidgetPlace, family: WidgetFamily): WidgetDraft {
  const families = [family]
  const placed: WidgetDraft = { ...draft, place, families }
  const typed = typesFor(families).includes(draft.type) ? placed : asValue(placed)
  const [first] = stylesFor(typed.type, families)
  const styled = first === undefined || stylesFor(typed.type, families).includes(typed.variant) ? typed : withVariant(typed, first)
  const plain: WidgetDraft = { ...styled, title: '', ...(hasRowRoom(families) ? {} : { showToday: false }), ...(place === 'home' ? {} : { showTrendUnit: false }) }
  const kept = { ...plain, bindings: plain.bindings.slice(0, mostValues(plain)) }
  const titled = { ...kept, title: styled.title }
  return hasRowRoom(families) && mostValues(titled) >= kept.bindings.length ? titled : kept
}

/** The unit's one switch: on when any number of a saved widget writes it. */
export function showsUnits(draft: Pick<WidgetDraft, 'type' | 'variant' | 'showUnit' | 'showRangeUnit' | 'showTrendUnit'>): boolean {
  return draft.showUnit || (draft.type === 'gauge' && draft.showRangeUnit) || (draft.variant === 'trend' && draft.showTrendUnit)
}

/** The value, the ends of its range and a trend's change write the unit, or none of them does. */
export function unitsPatch(on: boolean): Pick<WidgetDraft, 'showUnit' | 'showRangeUnit' | 'showTrendUnit'> {
  return { showUnit: on, showRangeUnit: on, showTrendUnit: false }
}

/** A name's length in the design schema. */
export const NAME_MAX = 80

/** The name of a copy: the first number not taken after the name it is a copy of. */
export function copyName(name: string, taken: readonly string[]): string {
  const unnumbered = name.replace(/ \d+$/, '')
  const base = taken.includes(unnumbered) ? unnumbered : name
  const named = (count: number): string => {
    const suffix = ` ${String(count)}`
    return `${base.slice(0, NAME_MAX - suffix.length)}${suffix}`
  }
  let count = 2
  while (taken.includes(named(count))) count += 1
  return named(count)
}

/** A copy to make for another slot: a name of its own, because a face lists the designs by name alone. */
export function copyOf(draft: WidgetDraft, id: string, taken: readonly string[]): WidgetDraft {
  return { ...draft, id, name: copyName(draft.name, taken) }
}

/** Switching type resets what belonged to the old one (variant, values, ends, tap); the same type keeps everything. */
export function withType(draft: WidgetDraft, type: WidgetType): WidgetDraft {
  if (draft.type === type) return draft
  const fresh = newDraft(draft.id, draft.place, type)
  return { ...fresh, families: draft.families, name: draft.name, color: draft.color, icon: draft.icon }
}

/** Switching variant keeps the values; the zones start with one empty threshold. */
export function withVariant(draft: WidgetDraft, variant: WidgetVariant): WidgetDraft {
  if (draft.variant === variant) return draft
  const zones = variant === 'zones' ? (draft.zones.length > 0 ? draft.zones : [EMPTY_FIXED]) : []
  const scale = variant === 'zones' || variant === 'stack' ? SINGLE_SCALE : draft.scale
  return { ...draft, variant, zones, scale }
}

/** The tap falls back to the type's default when it no longer applies. */
export function withTapFitting(draft: WidgetDraft): WidgetDraft {
  return tapsFor(draft.type).includes(draft.tap) ? draft : { ...draft, tap: defaultTapFor(draft.type) }
}

// ---------------------------------------------------------------- reading a design back

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && list.some((item) => item === value)
}

function bindingOfSource(source: Readonly<Record<string, unknown>>, key: string): DraftBinding | null {
  if (source.kind !== 'device' && source.kind !== 'camera') return null
  if (typeof source.deviceId !== 'number') return null
  const device = source.kind === 'device'
  return {
    key,
    deviceId: source.deviceId,
    ...(device && typeof source.cap === 'string' ? { cap: source.cap } : {}),
    ...(device && typeof source.path === 'string' ? { path: source.path } : {}),
    ...(device && typeof source.label === 'string' && source.label !== '' ? { label: source.label } : {}),
  }
}

function endOfRaw(end: unknown, sources: readonly Readonly<Record<string, unknown>>[]): DraftRangeEnd {
  if (!isRecord(end)) return EMPTY_FIXED
  if (end.kind === 'fixed' && typeof end.value === 'number') return { kind: 'fixed', text: String(end.value) }
  if (end.kind === 'today' && (end.of === 'min' || end.of === 'max')) return { kind: 'today', of: end.of }
  if (end.kind !== 'source') return EMPTY_FIXED
  const source = sources.find((s) => s.key === end.key)
  return source === undefined || typeof end.key !== 'string' ? EMPTY_FIXED : { kind: 'device', binding: bindingOfSource(source, end.key) }
}

function scaleOfRaw(raw: unknown): DraftScale {
  if (!isRecord(raw) || (raw.mode !== 'gradient' && raw.mode !== 'value')) return SINGLE_SCALE
  if (!isOneOf(PALETTE_ROLES, raw.from) || !isOneOf(PALETTE_ROLES, raw.to)) return SINGLE_SCALE
  return { mode: raw.mode, from: raw.from, mid: isOneOf(PALETTE_ROLES, raw.mid) ? raw.mid : null, to: raw.to }
}

interface Shape {
  readonly type: WidgetType
  readonly variant: WidgetVariant
}

/** The type and variant a primary tree stands for, or `null` when it is not one this designer writes. */
function shapeOfTree(tree: unknown): Shape | null {
  const kinds = kindsOf(tree)
  if (kinds.has('image')) return { type: 'camera', variant: 'picture' }
  const gauge = firstOfKind(tree, 'gauge')
  if (gauge !== null) {
    const variant = gauge.style === 'full' ? 'full' : gauge.style === 'bar' ? 'bar' : gauge.style === 'zones' ? 'zones' : 'arc'
    return { type: 'gauge', variant }
  }
  // A value with the day's extremes under it reads the same two ends as the three rows.
  if (hasGate(tree, LACKS_TODAY)) return { type: 'value', variant: 'number' }
  const spark = firstOfKind(tree, 'sparkline')
  if (spark !== null) {
    const variant = spark.style === 'area' || spark.style === 'extremes' || spark.style === 'bars' ? spark.style : 'line'
    return { type: 'line', variant }
  }
  if (kinds.has('grid')) return { type: 'list', variant: 'grid' }
  if (hasBindEnding(tree, '.min') || hasBindEnding(tree, '.minText')) return { type: 'gauge', variant: 'stack' }
  if (hasBindEnding(tree, '.label')) return { type: 'list', variant: 'rows' }
  if (hasBindEnding(tree, '.trendIcon') || hasBindEnding(tree, '.trend')) return { type: 'value', variant: 'trend' }
  // A value without its unit is its `number`; a control shows the state's text.
  if (kinds.has('value') || hasBindEnding(tree, '.number')) return { type: 'value', variant: 'number' }
  if (kinds.has('text') || kinds.has('icon')) return { type: 'control', variant: 'state' }
  return null
}

/** The trees that tell the type, the clearest first; a round slot's design holds the wide one too (`designFromDraft`). */
const TELLING: readonly WidgetFamily[] = ['small', 'medium', 'accessoryRectangular', 'accessoryInline', 'accessoryCircular', 'accessoryCorner']

/** The formats a stored design offers and has a tree for. */
function familiesOfRaw(place: WidgetPlace, offered: unknown, sizes: Readonly<Record<string, unknown>>): readonly WidgetFamily[] {
  const listed: readonly unknown[] = Array.isArray(offered) ? offered : []
  return formatsOf(place).filter((family) => listed.includes(family) && sizes[family] !== undefined)
}

/**
 * The draft of a raw design entry, or `null` when this build cannot read it: another version, no `place` (dropped, no
 * migration), or a source or tree it did not write.
 */
export function draftFromRaw(raw: unknown): WidgetDraft | null {
  if (!isRecord(raw) || raw.version !== 2 || typeof raw.id !== 'string' || typeof raw.name !== 'string') return null
  if (!isOneOf(WIDGET_PLACES, raw.place)) return null
  const place = raw.place
  const sources = (Array.isArray(raw.sources) ? raw.sources : []).filter(isRecord)
  if (!sources.every((s) => s.kind === 'device' || s.kind === 'camera')) return null
  const sizes = isRecord(raw.sizes) ? raw.sizes : {}
  const families = familiesOfRaw(place, raw.families, sizes)
  const telling = TELLING.map((family) => sizes[family]).find((tree) => tree !== undefined)
  const read = shapeOfTree(telling)
  // One line of a list is its values and nothing else: only the keys say it is one.
  const shape: Shape | null = read?.type === 'value' && sources[0]?.key === LIST_KEYS[0] ? { type: 'list', variant: 'rows' } : read
  if (families.length === 0 || shape === null || !isVariantOf(shape.type, shape.variant)) return null
  const tap = isOneOf(tapsFor(shape.type), raw.tap) ? raw.tap : defaultTapFor(shape.type)

  const first = sources[0]
  const range = first !== undefined && isRecord(first.range) ? first.range : {}
  const zoneEnds = Array.isArray(range.zones) ? range.zones.slice(0, MAX_ZONE_THRESHOLDS).map((end) => endOfRaw(end, sources)) : []
  const referenced = new Set(
    [range.min, range.max, ...(Array.isArray(range.zones) ? range.zones : [])].flatMap((end) => (isRecord(end) && end.kind === 'source' && typeof end.key === 'string' ? [end.key] : [])),
  )
  const bindings = sources.flatMap((source) => {
    if (typeof source.key !== 'string' || referenced.has(source.key)) return []
    const binding = bindingOfSource(source, MAIN_KEY)
    return binding === null ? [] : [binding]
  })
  const format = first !== undefined && isRecord(first.format) ? first.format : {}
  const style = isRecord(raw.style) ? raw.style : undefined
  const units = shape.type === 'camera' || shape.type === 'control' ? { value: false, range: false, trend: false } : unitsOfTrees(sizes)
  const gauge = firstOfKind(telling, 'gauge')
  return {
    id: raw.id,
    name: raw.name,
    title: shape.type === 'list' ? titleOfTrees(sizes) : '',
    place,
    families,
    type: shape.type,
    variant: shape.variant,
    bindings,
    color: colorChoiceOf(style).id,
    icon: typeof style?.icon === 'string' && isIconKey(style.icon) ? style.icon : null,
    unit: typeof format.unit === 'string' ? format.unit : null,
    precision: typeof format.precision === 'number' ? format.precision : null,
    showUnit: units.value,
    showRangeUnit: units.range,
    showTrendUnit: units.trend && !units.value,
    rangeMin: shape.type === 'gauge' ? endOfRaw(range.min, sources) : EMPTY_FIXED,
    rangeMax: shape.type === 'gauge' ? endOfRaw(range.max, sources) : EMPTY_FIXED,
    zones: shape.variant === 'zones' ? zoneEnds : [],
    trendWindow: first !== undefined && isOneOf(TREND_WINDOWS, first.trendWindow) ? first.trendWindow : DEFAULT_TREND_WINDOW,
    scale: gauge === null ? SINGLE_SCALE : scaleOfRaw(gauge.scale),
    ringFill: shape.variant === 'arc' && gauge?.bind === WHOLE_RING_BIND ? 'all' : 'value',
    showToday: hasGate(telling, LACKS_TODAY),
    tap,
  }
}

// ---------------------------------------------------------------- validation

export type DraftErrorKey = 'name' | 'value' | 'rangeMin' | 'rangeMax' | 'zone0' | 'zone1'

export type DraftErrors = Readonly<Partial<Record<DraftErrorKey, string>>>

/** The errors whose field is on the Value page (the value, the ends, the zones); the rest are on the last page. */
export function valuePageErrors(errors: DraftErrors): DraftErrors {
  return Object.fromEntries(Object.entries(errors).filter(([key]) => key !== 'name'))
}

export function hasErrors(errors: DraftErrors): boolean {
  return Object.keys(errors).length > 0
}

/** The number typed in a fixed range end, or `null` when it is empty or not a number. */
export function parseFixed(text: string): number | null {
  const trimmed = text.trim().replace(',', '.')
  if (trimmed === '') return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}

function endError(end: DraftRangeEnd, required: boolean): string | null {
  if (end.kind === 'today') return null
  if (end.kind === 'device') return end.binding === null ? 'deviceRequired' : null
  if (end.text.trim() === '') return required ? 'numberRequired' : null
  return parseFixed(end.text) === null ? 'numberInvalid' : null
}

/** Whether a type with this variant draws a gauge range. */
export function hasRange(draft: Pick<WidgetDraft, 'type'>): boolean {
  return draft.type === 'gauge'
}

/** What stops the draft from being saved, as i18n keys under `v2.widgets.errors`. */
export function validateDraft(draft: WidgetDraft): DraftErrors {
  const errors: { -readonly [K in DraftErrorKey]?: string } = {}
  if (draft.name.trim() === '') errors.name = 'nameRequired'
  if (draft.bindings.length === 0) errors.value = draft.type === 'camera' ? 'cameraRequired' : 'valueRequired'
  if (hasRange(draft)) {
    const min = endError(draft.rangeMin, false)
    const max = endError(draft.rangeMax, false)
    if (min !== null) errors.rangeMin = min
    if (max !== null) errors.rangeMax = max
    const low = draft.rangeMin.kind === 'fixed' ? parseFixed(draft.rangeMin.text) : null
    const high = draft.rangeMax.kind === 'fixed' ? parseFixed(draft.rangeMax.text) : null
    if (low !== null && high !== null && low >= high && errors.rangeMax === undefined) errors.rangeMax = 'rangeOrder'
    if (draft.variant === 'zones') {
      if (draft.zones.length === 0) errors.zone0 = 'numberRequired'
      draft.zones.forEach((end, index) => {
        const error = endError(end, true)
        const key = index === 0 ? 'zone0' : 'zone1'
        if (error !== null) errors[key] = error
      })
      const cuts = draft.zones.map((end) => (end.kind === 'fixed' ? parseFixed(end.text) : null))
      const [a, b] = cuts
      if (a !== null && a !== undefined && b !== null && b !== undefined && a >= b && errors.zone1 === undefined) errors.zone1 = 'zoneOrder'
    }
  }
  return errors
}

// ---------------------------------------------------------------- writing a design

type PlainSource = RecordSource & { readonly deviceId: number }

/** The source of a value: a device value with its cap and path. */
function deviceSource(binding: DraftBinding, key: string): PlainSource {
  return {
    key,
    kind: 'device',
    deviceId: binding.deviceId,
    ...(binding.cap !== undefined ? { cap: binding.cap } : {}),
    ...(binding.path !== undefined ? { path: binding.path } : {}),
  }
}

interface EndPlan {
  readonly range: Readonly<Record<string, unknown>>
  readonly extra: readonly PlainSource[]
}

/** The ends and thresholds of a gauge: the `range` of its source and the extra sources a device end needs. */
function rangePlan(draft: WidgetDraft): EndPlan {
  const range: Record<string, unknown> = {}
  const extra: PlainSource[] = []
  const place = (end: DraftRangeEnd, key: string): unknown => {
    if (end.kind === 'device') {
      if (end.binding === null) return undefined
      extra.push(deviceSource(end.binding, key))
      return { kind: 'source', key }
    }
    if (end.kind === 'today') return { kind: 'today', of: end.of }
    const value = parseFixed(end.text)
    return value === null ? undefined : { kind: 'fixed', value }
  }
  for (const [side, end] of [['min', draft.rangeMin], ['max', draft.rangeMax]] as const) {
    const planned = place(end, side)
    if (planned !== undefined) range[side] = planned
  }
  if (draft.variant === 'zones') {
    const zones = draft.zones.slice(0, MAX_ZONE_THRESHOLDS).flatMap((end, index) => {
      const planned = place(end, ZONE_KEYS[index] ?? `z${String(index)}`)
      return planned === undefined ? [] : [planned]
    })
    if (zones.length > 0) range.zones = zones
  }
  return { range, extra }
}

function sourcesOf(draft: WidgetDraft): readonly RecordSource[] {
  if (draft.type === 'camera') {
    const camera = draft.bindings[0]
    return camera === undefined ? [] : [{ key: 'cam', kind: 'camera', deviceId: camera.deviceId }]
  }
  const look = typeHasLook(draft.type)
  const format =
    look && (draft.unit !== null || draft.precision !== null)
      ? { ...(draft.unit !== null ? { unit: draft.unit } : {}), ...(draft.precision !== null ? { precision: Math.min(Math.max(draft.precision, 0), MAX_DECIMALS) } : {}) }
      : undefined
  const withFormat = (source: PlainSource): PlainSource => (format === undefined ? source : { ...source, format })
  if (draft.type === 'list') {
    return draft.bindings.slice(0, MULTI_MAX_ROWS).map((binding, index) =>
      withFormat({ ...deviceSource(binding, LIST_KEYS[index] ?? `r${String(index)}`), ...(binding.label !== undefined && binding.label !== '' ? { label: binding.label } : {}) }),
    )
  }
  const main = draft.bindings[0]
  if (main === undefined) return []
  const { range, extra } = hasRange(draft) ? rangePlan(draft) : { range: writesToday(draft) ? TODAY_RANGE : {}, extra: [] }
  const trend = (draft.variant === 'trend' || draft.type === 'line') ? { trendWindow: draft.trendWindow } : {}
  return [withFormat({ ...deviceSource(main, MAIN_KEY), ...(Object.keys(range).length > 0 ? { range } : {}), ...trend }), ...extra]
}

function treeScale(draft: WidgetDraft): { readonly mode: 'gradient' | 'value'; readonly from: PaletteRoleId; readonly mid?: PaletteRoleId; readonly to: PaletteRoleId } | null {
  if (draft.type !== 'gauge' || draft.variant === 'zones' || draft.variant === 'stack' || draft.scale.mode === 'single') return null
  const { mode, from, mid, to } = draft.scale
  return { mode, from, to, ...(mid !== null ? { mid } : {}) }
}

/**
 * The design a draft stands for, offered in the draft's formats alone. A round slot's design also HOLDS the wide tree of its
 * place, offered nowhere: a round face has no node for a trend, a chart or a unit, and the native side reads whether the
 * design has one from its other trees (`WidgetInterpreter.foot`, `percent`, `corner`).
 */
export function designFromDraft(draft: WidgetDraft): WidgetDesignRecord {
  const choice = WIDGET_COLOR_CHOICES.find((c) => c.id === draft.color) ?? colorChoiceOf(undefined)
  const style: Readonly<Record<string, unknown>> | undefined = typeHasLook(draft.type)
    ? { ...choice.style, ...(draft.icon !== null ? { icon: draft.icon } : {}) }
    : undefined
  const sources = sourcesOf(draft)
  const keys = sources.map((s) => s.key)
  const trees = variantTrees(draft.place, draft.type, draft.variant, { keys: draft.type === 'list' ? keys : [MAIN_KEY], scale: treeScale(draft), coloured: coloursWholeRing(draft), units: { value: draft.showUnit, range: draft.showRangeUnit, trend: draft.showTrendUnit }, icon: draft.icon !== null, today: writesToday(draft), title: draft.type === 'list' ? draft.title.trim() : '' })
  const families = formatsOf(draft.place).filter((family) => draft.families.includes(family) && trees[family] !== undefined)
  const held = WIDGET_FAMILIES.filter((family) => families.includes(family) || (family === 'accessoryRectangular' && families.some(isRoundFamily)))
  return {
    version: 2,
    id: draft.id,
    name: draft.name.trim(),
    place: draft.place,
    families,
    sources,
    ...(style !== undefined && Object.keys(style).length > 0 ? { style } : {}),
    sizes: Object.fromEntries(held.flatMap((family) => (trees[family] === undefined ? [] : [[family, trees[family]]]))),
    tap: draft.tap,
  }
}

/** Two drafts are the same edit. */
export function sameDraft(a: WidgetDraft, b: WidgetDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** The node kinds of the tree a draft would write for a format (specs). */
export function treeOf(draft: WidgetDraft, family: WidgetFamily): TreeNode | undefined {
  return designFromDraft(draft).sizes[family]
}

// ---------------------------------------------------------------- lists

/**
 * The list after saving one design: the raw hub list with the design replaced (or appended), every other entry
 * untouched, so an entry this build cannot read is never lost.
 */
export function listWithDesign<T extends { readonly id: string }>(raw: unknown, record: T): readonly unknown[] {
  const current: readonly unknown[] = Array.isArray(raw) ? raw : []
  const at = current.findIndex((entry) => isRecord(entry) && entry.id === record.id)
  return at < 0 ? [...current, record] : current.map((entry, index) => (index === at ? record : entry))
}

/** A stored design this build refuses to draw because it has no place (or an unknown one): listed so it can be deleted. */
export interface RefusedDesign {
  readonly id: string
  readonly name: string
}

/** The version 2 entries of `raw` with an id and no readable place: native keeps them as a refused notice, so does the page. */
export function refusedOf(raw: unknown): readonly RefusedDesign[] {
  return (Array.isArray(raw) ? raw : []).flatMap((entry: unknown) =>
    isRecord(entry) && entry.version === 2 && typeof entry.id === 'string' && !isOneOf(WIDGET_PLACES, entry.place)
      ? [{ id: entry.id, name: typeof entry.name === 'string' ? entry.name : '' }]
      : [],
  )
}

export function listWithout(raw: unknown, id: string): readonly unknown[] {
  const current: readonly unknown[] = Array.isArray(raw) ? raw : []
  return current.filter((entry) => !(isRecord(entry) && entry.id === id))
}

export function designIdsOf(raw: unknown): readonly string[] {
  return (Array.isArray(raw) ? raw : []).flatMap((entry: unknown) => (isRecord(entry) && typeof entry.id === 'string' ? [entry.id] : []))
}
