/**
 * The designer's local draft (planning#1353): what the form edits, and the two-way mapping to the `WidgetDesign` v2
 * document (planning#1399): sources plus one tree per size class. The template is not stored in a design; it picks
 * the preset trees on the way out ({@link treesFor}) and is read back from the trees on the way in. Pure — no React.
 */
import { WidgetDesignSchema, isIconKey, type WidgetTap } from '@dominevo/types/client'
import type { WidgetFamily, WidgetTemplate } from './widget-templates.js'
import type { IconKey, WidgetDesign, WidgetRange, WidgetRangeEnd as RangeEnd, WidgetSource, WidgetStyle } from '@dominevo/types'
import type { PickedValue } from '../../components/device-value-picker/device-value-picker-model.js'
import {
  MAX_DECIMALS,
  MULTI_MAX_ROWS,
  WIDGET_COLOR_CHOICES,
  colorChoiceOf,
  defaultTapFor,
  familiesFor,
  maxBindingsFor,
  tapsFor,
  templateHasLook,
  type WidgetColorChoice,
} from './widget-design-rules.js'
import { hasLabelBind, kindsOf, treesFor } from './widget-preset-trees.js'

/** The caption's length, so a row never wraps a widget. */
export const LABEL_MAX = 24

export interface DraftBinding {
  readonly key: string
  readonly deviceId: number
  readonly cap?: string
  readonly path?: string
  /** The caption of a `multi` row. */
  readonly label?: string
}

/** One end of a gauge as typed: a number in the display unit, or a device value. */
export type DraftRangeEnd =
  | { readonly kind: 'fixed'; readonly text: string }
  | { readonly kind: 'device'; readonly binding: DraftBinding | null }

export interface WidgetDraft {
  readonly id: string
  readonly name: string
  readonly template: WidgetTemplate
  readonly bindings: readonly DraftBinding[]
  readonly color: WidgetColorChoice['id']
  /** `null`: the template's own icon. */
  readonly icon: IconKey | null
  /** `null` is Auto: the device's display rule. */
  readonly unit: string | null
  /** `null` is Auto: the device's display rule. */
  readonly precision: number | null
  readonly rangeMin: DraftRangeEnd
  readonly rangeMax: DraftRangeEnd
  readonly tap: WidgetTap
}

/** The design as it is written: the v2 document. */
export type WidgetDesignRecord = WidgetDesign

type DeviceSource = Extract<WidgetSource, { readonly kind: 'device' }>

const EMPTY_FIXED: DraftRangeEnd = { kind: 'fixed', text: '' }

export function newDraft(id: string): WidgetDraft {
  return {
    id,
    name: '',
    template: 'device-state',
    bindings: [],
    color: 'accent',
    icon: null,
    unit: null,
    precision: null,
    rangeMin: EMPTY_FIXED,
    rangeMax: EMPTY_FIXED,
    tap: defaultTapFor('device-state'),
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
    key: 'main',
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

/** Switching template keeps what still fits: the first binding, the look, the name; the tap falls back when it no longer applies. */
export function withTemplate(draft: WidgetDraft, template: WidgetTemplate): WidgetDraft {
  const bindings = draft.bindings.slice(0, maxBindingsFor(template))
  const tap = tapsFor(template).includes(draft.tap) ? draft.tap : defaultTapFor(template)
  return { ...draft, template, bindings, tap }
}

const MAIN_KEY = 'main'

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function draftBindingOf(source: WidgetSource, key: string = MAIN_KEY): DraftBinding | null {
  if (source.kind !== 'device' && source.kind !== 'camera') return null
  const { deviceId } = source
  if (deviceId === undefined) return null
  const { cap, path, label } = source.kind === 'device' ? source : { cap: undefined, path: undefined, label: undefined }
  return {
    key,
    deviceId,
    ...(cap !== undefined ? { cap } : {}),
    ...(path !== undefined ? { path } : {}),
    ...(label !== undefined && label !== '' ? { label } : {}),
  }
}

function draftEnd(end: RangeEnd | undefined, sources: readonly WidgetSource[]): DraftRangeEnd {
  if (end === undefined) return EMPTY_FIXED
  if (end.kind === 'fixed') return { kind: 'fixed', text: String(end.value) }
  const source = sources.find((s) => s.key === end.key)
  return source === undefined ? EMPTY_FIXED : { kind: 'device', binding: draftBindingOf(source, end.key) }
}

/** The template a design's trees stand for, or `null` when they are not one this designer makes. */
function templateOfDesign(design: WidgetDesign): WidgetTemplate | null {
  if (!design.sources.every((s) => s.kind === 'device' || s.kind === 'camera')) return null
  if (design.sources.some((s) => s.kind === 'camera')) return 'camera-snapshot'
  const trees = Object.values(design.sizes)
  if (trees.some((tree) => kindsOf(tree).has('gauge'))) return 'gauge'
  if (trees.some(hasLabelBind)) return 'multi'
  return trees.some((tree) => kindsOf(tree).has('value')) ? 'value' : 'device-state'
}

export function draftFromDesign(design: WidgetDesign): WidgetDraft | null {
  const template = templateOfDesign(design)
  if (template === null) return null
  const first = design.sources[0]
  const range = first?.kind === 'device' ? (first.range ?? {}) : {}
  const referenced = new Set([range.min, range.max].flatMap((end) => (end?.kind === 'source' ? [end.key] : [])))
  const bindings = design.sources.flatMap((source) => (referenced.has(source.key) ? [] : [draftBindingOf(source)]).filter((b): b is DraftBinding => b !== null))
  const format = first?.kind === 'device' ? (first.format ?? {}) : {}
  return {
    id: design.id,
    name: design.name,
    template,
    bindings,
    color: colorChoiceOf(design.style).id,
    icon: design.style?.icon !== undefined && isIconKey(design.style.icon) ? design.style.icon : null,
    unit: format.unit ?? null,
    precision: format.precision ?? null,
    rangeMin: draftEnd(range.min, design.sources),
    rangeMax: draftEnd(range.max, design.sources),
    tap: design.tap,
  }
}

/** The draft of a raw hub entry, or `null` when this build cannot read it (another version, a source or tree it did not write). */
export function draftFromRaw(raw: unknown): WidgetDraft | null {
  const parsed = WidgetDesignSchema.safeParse(raw)
  return parsed.success ? draftFromDesign(parsed.data) : null
}

export type DraftErrorKey = 'name' | 'value' | 'rangeMin' | 'rangeMax'

export type DraftErrors = Readonly<Partial<Record<DraftErrorKey, string>>>

/** The number typed in a fixed range end, or `null` when it is empty or not a number. */
export function parseFixed(text: string): number | null {
  const trimmed = text.trim().replace(',', '.')
  if (trimmed === '') return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}

/** What stops the draft from being saved, as i18n keys under `v2.widgets.errors`. */
export function validateDraft(draft: WidgetDraft): DraftErrors {
  const errors: { -readonly [K in DraftErrorKey]?: string } = {}
  if (draft.name.trim() === '') errors.name = 'nameRequired'
  if (draft.bindings.length === 0) errors.value = draft.template === 'camera-snapshot' ? 'cameraRequired' : 'valueRequired'
  if (draft.template === 'gauge') {
    for (const [key, end] of [['rangeMin', draft.rangeMin], ['rangeMax', draft.rangeMax]] as const) {
      const bad = end.kind === 'fixed' ? end.text.trim() !== '' && parseFixed(end.text) === null : end.binding === null
      if (bad) errors[key] = end.kind === 'fixed' ? 'numberInvalid' : 'deviceRequired'
    }
    const min = draft.rangeMin.kind === 'fixed' ? parseFixed(draft.rangeMin.text) : null
    const max = draft.rangeMax.kind === 'fixed' ? parseFixed(draft.rangeMax.text) : null
    if (min !== null && max !== null && min >= max && errors.rangeMax === undefined) errors.rangeMax = 'rangeOrder'
  }
  return errors
}

/** The source of a value: a camera, or a device value with its cap and path. */
function deviceSource(binding: DraftBinding, key: string): DeviceSource {
  return {
    key,
    kind: 'device',
    deviceId: binding.deviceId,
    ...(binding.cap !== undefined ? { cap: binding.cap } : {}),
    ...(binding.path !== undefined ? { path: binding.path } : {}),
  }
}

/** The families a saved design is offered in: every one its template fits that has a v2 tree (never the corner). */
export function familiesOfDraft(draft: WidgetDraft): readonly [WidgetFamily, ...WidgetFamily[]] {
  const trees = treesFor(draft.template, ['a', 'b'])
  const [first, ...rest] = familiesFor(draft.template).filter((family) => trees[family] !== undefined)
  return [first ?? 'small', ...rest]
}

/** The ends of a gauge: the `range` of its source and the extra sources a device end needs. */
function gaugeRange(draft: WidgetDraft): { readonly range?: WidgetRange; readonly extra: readonly DeviceSource[] } {
  const range: { -readonly [S in 'min' | 'max']?: RangeEnd } = {}
  const extra: DeviceSource[] = []
  for (const [side, end] of [['min', draft.rangeMin], ['max', draft.rangeMax]] as const) {
    if (end.kind === 'device') {
      if (end.binding === null) continue
      extra.push(deviceSource(end.binding, side))
      range[side] = { kind: 'source', key: side }
    } else {
      const value = parseFixed(end.text)
      if (value !== null) range[side] = { kind: 'fixed', value }
    }
  }
  return { ...(Object.keys(range).length > 0 ? { range } : {}), extra }
}

function sourcesOf(draft: WidgetDraft): readonly WidgetSource[] {
  if (draft.template === 'camera-snapshot') {
    const camera = draft.bindings[0]
    return camera === undefined ? [] : [{ key: 'cam', kind: 'camera', deviceId: camera.deviceId }]
  }
  const look = templateHasLook(draft.template)
  const format =
    look && (draft.unit !== null || draft.precision !== null)
      ? { ...(draft.unit !== null ? { unit: draft.unit } : {}), ...(draft.precision !== null ? { precision: Math.min(Math.max(draft.precision, 0), MAX_DECIMALS) } : {}) }
      : undefined
  const withFormat = (source: DeviceSource): DeviceSource => (format === undefined ? source : { ...source, format })
  if (draft.template === 'multi') {
    return draft.bindings.slice(0, MULTI_MAX_ROWS).map((binding, index) =>
      withFormat({ ...deviceSource(binding, MULTI_KEYS[index] ?? `r${String(index)}`), ...(binding.label !== undefined && binding.label !== '' ? { label: binding.label } : {}) }),
    )
  }
  const main = draft.bindings[0]
  if (main === undefined) return []
  const { range, extra } = draft.template === 'gauge' ? gaugeRange(draft) : { range: undefined, extra: [] }
  return [withFormat({ ...deviceSource(main, MAIN_KEY), ...(range !== undefined ? { range } : {}) }), ...extra]
}

const MULTI_KEYS = ['a', 'b', 'c', 'd'] as const

/** The design a draft stands for. The caller has validated it ({@link validateDraft}). */
export function designFromDraft(draft: WidgetDraft): WidgetDesignRecord {
  const choice = WIDGET_COLOR_CHOICES.find((c) => c.id === draft.color) ?? colorChoiceOf(undefined)
  const style: WidgetStyle | undefined = templateHasLook(draft.template)
    ? { ...choice.style, ...(draft.icon !== null ? { icon: draft.icon } : {}) }
    : undefined
  const sources = sourcesOf(draft)
  const trees = treesFor(draft.template, sources.map((s) => s.key))
  const families = familiesOfDraft(draft)
  return {
    version: 2,
    id: draft.id,
    name: draft.name.trim(),
    families: [...families],
    sources: [...sources],
    ...(style !== undefined && Object.keys(style).length > 0 ? { style } : {}),
    sizes: Object.fromEntries(families.flatMap((family) => (trees[family] === undefined ? [] : [[family, trees[family]]]))),
    tap: draft.tap,
  }
}

/** Two drafts are the same edit. */
export function sameDraft(a: WidgetDraft, b: WidgetDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * The list after saving one design: the raw hub list with the design replaced (or appended), every other entry
 * untouched, so an entry this build cannot read is never lost.
 */
export function listWithDesign<T extends { readonly id: string }>(raw: unknown, record: T): readonly unknown[] {
  const current: readonly unknown[] = Array.isArray(raw) ? raw : []
  const at = current.findIndex((entry) => isRecord(entry) && entry.id === record.id)
  return at < 0 ? [...current, record] : current.map((entry, index) => (index === at ? record : entry))
}

export function listWithout(raw: unknown, id: string): readonly unknown[] {
  const current: readonly unknown[] = Array.isArray(raw) ? raw : []
  return current.filter((entry) => !(isRecord(entry) && entry.id === id))
}

export function designIdsOf(raw: unknown): readonly string[] {
  return (Array.isArray(raw) ? raw : []).flatMap((entry: unknown) => (isRecord(entry) && typeof entry.id === 'string' ? [entry.id] : []))
}
