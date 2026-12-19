/**
 * The designer's local draft (planning#1353): what the form edits, and the two-way mapping to the published
 * `WidgetDesign` v1. Pure — no React.
 *
 * `label` (the caption of a `multi` row) is NOT in the hub's `WidgetBindingSchema` yet, so the app keeps it in its own
 * type: {@link DraftBinding} carries it, {@link WidgetDesignRecord} writes it, and {@link draftFromRaw} reads it from
 * the raw hub value, which the lossless `viewer.widgets` section keeps as received.
 */
import {
  WidgetDesignSchema,
  type WidgetDesign,
  type WidgetFamily,
  type WidgetRangeEnd,
  type WidgetTap,
  type WidgetTemplate,
} from '@dominevo/types/client'
import type { IconKey } from '@dominevo/types'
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

/** The caption's length, so a row never wraps a widget. */
export const LABEL_MAX = 24

export interface DraftBinding {
  readonly key: string
  readonly deviceId: number
  readonly cap?: string
  readonly path?: string
  /** The caption of a `multi` row. Not in the published schema yet. */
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

/** The design as it is written: the published shape, its bindings widened by the app-local caption. */
export type WidgetDesignRecord = Omit<WidgetDesign, 'bindings'> & { readonly bindings: readonly DraftBinding[] }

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

function draftEnd(end: WidgetRangeEnd | undefined): DraftRangeEnd {
  if (end === undefined) return EMPTY_FIXED
  if (end.kind === 'fixed') return { kind: 'fixed', text: String(end.value) }
  return { kind: 'device', binding: { key: end.binding.key, deviceId: end.binding.deviceId, ...(end.binding.cap !== undefined ? { cap: end.binding.cap } : {}), ...(end.binding.path !== undefined ? { path: end.binding.path } : {}) } }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The captions of a raw design's bindings, by position (the published schema strips them). */
function rawLabels(raw: unknown): readonly (string | undefined)[] {
  if (!isRecord(raw) || !Array.isArray(raw.bindings)) return []
  return raw.bindings.map((entry: unknown) => (isRecord(entry) && typeof entry.label === 'string' ? entry.label : undefined))
}

export function draftFromDesign(design: WidgetDesign, raw?: unknown): WidgetDraft {
  const labels = rawLabels(raw)
  const bindings = design.bindings.map((binding, index) => {
    const label = labels[index]
    return label === undefined ? binding : { ...binding, label }
  })
  return {
    id: design.id,
    name: design.name,
    template: design.template,
    bindings,
    color: colorChoiceOf(design.style).id,
    icon: design.style?.icon ?? null,
    unit: design.format?.unit ?? null,
    precision: design.format?.precision ?? null,
    rangeMin: draftEnd(design.range?.min),
    rangeMax: draftEnd(design.range?.max),
    tap: design.tap ?? defaultTapFor(design.template),
  }
}

/** The draft of a raw hub entry, or `null` when this build cannot read it (a `version: 2`, a template it does not know). */
export function draftFromRaw(raw: unknown): WidgetDraft | null {
  const parsed = WidgetDesignSchema.safeParse(raw)
  return parsed.success ? draftFromDesign(parsed.data, raw) : null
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

function wireEnd(end: DraftRangeEnd, key: 'min' | 'max'): WidgetRangeEnd | undefined {
  if (end.kind === 'device') {
    return end.binding === null
      ? undefined
      : { kind: 'device', binding: { key, deviceId: end.binding.deviceId, ...(end.binding.cap !== undefined ? { cap: end.binding.cap } : {}), ...(end.binding.path !== undefined ? { path: end.binding.path } : {}) } }
  }
  const value = parseFixed(end.text)
  return value === null ? undefined : { kind: 'fixed', value }
}

/** The families a saved design is offered in: every one its template fits. */
export function familiesOfDraft(draft: WidgetDraft): readonly [WidgetFamily, ...WidgetFamily[]] {
  const [first, ...rest] = familiesFor(draft.template)
  return [first ?? 'small', ...rest]
}

/** The design a draft stands for. The caller has validated it ({@link validateDraft}). */
export function designFromDraft(draft: WidgetDraft): WidgetDesignRecord {
  const choice = WIDGET_COLOR_CHOICES.find((c) => c.id === draft.color) ?? colorChoiceOf(undefined)
  const look = templateHasLook(draft.template)
  const style = look ? { ...choice.style, ...(draft.icon !== null ? { icon: draft.icon } : {}) } : undefined
  const format =
    look && (draft.unit !== null || draft.precision !== null)
      ? { ...(draft.unit !== null ? { unit: draft.unit } : {}), ...(draft.precision !== null ? { precision: Math.min(Math.max(draft.precision, 0), MAX_DECIMALS) } : {}) }
      : undefined
  const min = draft.template === 'gauge' ? wireEnd(draft.rangeMin, 'min') : undefined
  const max = draft.template === 'gauge' ? wireEnd(draft.rangeMax, 'max') : undefined
  const bindings = draft.bindings.slice(0, draft.template === 'multi' ? MULTI_MAX_ROWS : 1).map((b) => ({ ...b, key: 'main' }))
  return {
    version: 1,
    id: draft.id,
    name: draft.name.trim(),
    families: [...familiesOfDraft(draft)],
    template: draft.template,
    bindings,
    ...(style !== undefined && Object.keys(style).length > 0 ? { style } : {}),
    ...(format !== undefined ? { format } : {}),
    ...(min !== undefined || max !== undefined ? { range: { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) } } : {}),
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
