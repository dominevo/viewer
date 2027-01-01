/**
 * settings-form-model — the pure half of the kit's `SettingsSchemaForm` (planning#945): an addon's
 * settings schema as the hub serves it (`addonSettings.getScopedSettings`, the same schema the admin
 * UI derives its form from) read into a small field model, the draft rules (which keys a Save sends),
 * the conditional visibility, and the write-only secret rules. No React here.
 *
 * Mirrors the admin renderer's semantics: a field shows its `value`, else its `default`; `showWhen`
 * hides a field by a sibling's value; a Save sends only the keys whose draft differs from what the hub
 * served; a secret is known only as its view (`{ $secret, v, set }`) or `null`, and is written as a
 * typed string (change), `{ $secretClear: true }` (clear), or not at all (keep; an empty string is KEEP).
 */
import type { ConfigAddonActionButtonField } from '@dominevo/types'

export interface SettingsCondition {
  readonly field: string
  readonly equals?: unknown
  readonly notEquals?: unknown
  readonly in?: readonly unknown[]
  readonly notIn?: readonly unknown[]
  readonly includes?: unknown
  readonly notIncludes?: unknown
}

export interface SettingsOption {
  readonly value: string
  readonly label: string
}

interface FieldBase {
  readonly key: string
  readonly label: string
  readonly description?: string
  readonly showWhen?: SettingsCondition
  /** What the hub served for the field: its stored value, else its default (a secret: its view or `null`). */
  readonly initial: unknown
}

/** How a list of paths is stored: one per line in a string, or a string array. */
export type PathListStorage = 'lines' | 'array'

/** Whose disk a path field browses: the hub, one fixed node, or the node another field of the form holds. */
export type SettingsPathNode =
  | { readonly kind: 'hub' }
  | { readonly kind: 'fixed'; readonly nodeId: string }
  | { readonly kind: 'field'; readonly key: string }
  /** The field names a sibling this form does not have, or one whose value is not a node id: nothing to browse. */
  | { readonly kind: 'unknown'; readonly key: string }

export const HUB_NODE_ID = 'hub'

export interface ArrayRowRules {
  readonly defaultItem?: Readonly<Record<string, unknown>>
  readonly minRows?: number
  readonly maxRows?: number
}

/** An addon's own action on a form row, as `@dominevo/types` declares an `addon-action-button`. */
export type SettingsAction = Pick<
  ConfigAddonActionButtonField,
  'type' | 'key' | 'label' | 'addonId' | 'action' | 'buttonLabel' | 'variant' | 'paramsFromForm' | 'paramsStatic' | 'includeDeviceId' | 'prompt' | 'successMessage' | 'assignResult' | 'confirmMessage'
>

export type SettingsField =
  /** `time`: the schema's own `pattern` admits a time of day and nothing else, so it is picked, not typed. */
  | (FieldBase & { readonly kind: 'text'; readonly time: boolean; readonly required: boolean; readonly placeholder?: string })
  | (FieldBase & { readonly kind: 'action'; readonly button: SettingsAction })
  | (FieldBase & { readonly kind: 'textarea' })
  | (FieldBase & { readonly kind: 'path'; readonly list: boolean; readonly listStorage: PathListStorage; readonly node: SettingsPathNode })
  | (FieldBase & { readonly kind: 'number'; readonly min?: number; readonly max?: number; readonly step?: number; readonly required: boolean; readonly unit?: string })
  | (FieldBase & { readonly kind: 'boolean' })
  | (FieldBase & { readonly kind: 'select'; readonly options: readonly SettingsOption[] })
  | (FieldBase & { readonly kind: 'multiselect'; readonly options: readonly SettingsOption[]; readonly creatable: boolean })
  | (FieldBase & { readonly kind: 'secret' })
  | (FieldBase & { readonly kind: 'info'; readonly content: string; readonly html: boolean })
  | (FieldBase &
      ArrayRowRules & {
        readonly kind: 'array'
        readonly itemFields: readonly SettingsField[]
        readonly itemIdKey: string
        readonly reorderable: boolean
        readonly fixedRows: boolean
        readonly rowTitleTemplate?: string
        readonly addLabel?: string
        readonly emptyMessage?: string
      })
  | (FieldBase & { readonly kind: 'unsupported'; readonly type: string })

export type SettingsFieldKind = SettingsField['kind']

export interface SettingsSection {
  readonly id: string
  readonly title: string
  readonly description?: string
  readonly fields: readonly SettingsField[]
}

export interface SettingsSchema {
  readonly sections: readonly SettingsSection[]
}

export type SettingsValues = Readonly<Record<string, unknown>>
export type SettingsRow = Readonly<Record<string, unknown>>

/** The write instruction that removes a stored secret. */
export const SECRET_CLEAR = { $secretClear: true } as const

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => sameValue(item, b[index]))
  if (isRecord(a) && isRecord(b)) {
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every((key) => key in b && sameValue(a[key], b[key]))
  }
  return false
}

function parseCondition(raw: unknown): SettingsCondition | undefined {
  if (!isRecord(raw)) return undefined
  const field = text(raw['field'])
  if (field === undefined) return undefined
  return {
    field,
    ...('equals' in raw ? { equals: raw['equals'] } : {}),
    ...('notEquals' in raw ? { notEquals: raw['notEquals'] } : {}),
    ...(Array.isArray(raw['in']) ? { in: raw['in'] } : {}),
    ...(Array.isArray(raw['notIn']) ? { notIn: raw['notIn'] } : {}),
    ...('includes' in raw ? { includes: raw['includes'] } : {}),
    ...('notIncludes' in raw ? { notIncludes: raw['notIncludes'] } : {}),
  }
}

function parseOptions(raw: unknown): readonly SettingsOption[] {
  if (!Array.isArray(raw)) return []
  const out: SettingsOption[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const value = item['value']
    const label = text(item['label'])
    if ((typeof value === 'string' || typeof value === 'number') && label !== undefined) out.push({ value: String(value), label })
  }
  return out
}

function parsePathNode(raw: unknown): SettingsPathNode {
  if (isRecord(raw)) {
    const nodeId = text(raw['nodeId'])
    const key = text(raw['key'])
    if (raw['kind'] === 'fixed' && nodeId !== undefined && nodeId !== '') return { kind: 'fixed', nodeId }
    if (raw['kind'] === 'field' && key !== undefined && key !== '') return { kind: 'field', key }
  }
  return { kind: 'hub' }
}

/** The node a path field browses, as the admin form resolves it: an unset node field means the hub. `null`: the node cannot be told. */
export function pathNodeId(node: SettingsPathNode, values: SettingsValues): string | null {
  if (node.kind === 'unknown') return null
  if (node.kind === 'fixed') return node.nodeId
  if (node.kind === 'field') {
    const chosen = values[node.key]
    return typeof chosen === 'string' && chosen !== '' ? chosen : HUB_NODE_ID
  }
  return HUB_NODE_ID
}

function initialOf(raw: Readonly<Record<string, unknown>>, fallback: unknown): unknown {
  const value = raw['value']
  return value === undefined || value === null ? (raw['default'] ?? fallback) : value
}

const TIMES = ['00:00', '09:05', '19:30', '23:59']
const NOT_TIMES = ['', '0900', '9h', '24:00', '12:60', '12:00 ', '12:00:00', 'ab:cd']

/** Whether a text field's `pattern` (anchored, as an HTML pattern is) admits HH:MM and refuses what is not one. */
function isClockPattern(pattern: string | undefined): boolean {
  if (pattern === undefined) return false
  try {
    const admits = new RegExp(`^(?:${pattern})$`)
    return TIMES.every((time) => admits.test(time)) && NOT_TIMES.every((other) => !admits.test(other))
  } catch {
    return false
  }
}

function stringRecord(raw: unknown): Readonly<Record<string, string>> | undefined {
  if (!isRecord(raw)) return undefined
  return Object.fromEntries(Object.entries(raw).flatMap(([key, value]) => (typeof value === 'string' ? [[key, value]] : [])))
}

function parsePrompt(raw: unknown): SettingsAction['prompt'] {
  if (!isRecord(raw)) return undefined
  const param = text(raw['param'])
  if (param === undefined) return undefined
  const title = text(raw['title'])
  const message = text(raw['message'])
  const placeholder = text(raw['placeholder'])
  return { param, ...(title !== undefined ? { title } : {}), ...(message !== undefined ? { message } : {}), ...(placeholder !== undefined ? { placeholder } : {}) }
}

/** `null` when the button does not say which addon, action or words it has. */
function parseAction(raw: Readonly<Record<string, unknown>>, key: string): SettingsAction | null {
  const addonId = text(raw['addonId'])
  const action = text(raw['action'])
  const buttonLabel = text(raw['buttonLabel'])
  if (addonId === undefined || action === undefined || buttonLabel === undefined) return null
  const variant = raw['variant']
  const paramsFromForm = stringRecord(raw['paramsFromForm'])
  const assigns = stringRecord(raw['assignResult'])
  const prompt = parsePrompt(raw['prompt'])
  const successMessage = text(raw['successMessage'])
  const confirmMessage = text(raw['confirmMessage'])
  return {
    type: 'addon-action-button',
    key,
    label: text(raw['label']) ?? buttonLabel,
    addonId,
    action,
    buttonLabel,
    ...(variant === 'default' || variant === 'primary' || variant === 'danger' ? { variant } : {}),
    ...(paramsFromForm !== undefined ? { paramsFromForm } : {}),
    ...(isRecord(raw['paramsStatic']) ? { paramsStatic: raw['paramsStatic'] } : {}),
    ...(raw['includeDeviceId'] === true ? { includeDeviceId: true } : {}),
    ...(prompt !== undefined ? { prompt } : {}),
    ...(successMessage !== undefined ? { successMessage } : {}),
    ...(assigns !== undefined ? { assignResult: assigns } : {}),
    ...(confirmMessage !== undefined ? { confirmMessage } : {}),
  }
}

/** A secret is known as its view or `null`; a plaintext string a hub should never send reads as "set" and is dropped. */
function secretView(value: unknown): unknown {
  if (isRecord(value)) return value
  return typeof value === 'string' && value !== '' ? { $secret: null, v: 1, set: true } : null
}

function parseField(raw: unknown): SettingsField | null {
  if (!isRecord(raw)) return null
  const type = text(raw['type'])
  const key = text(raw['key'])
  if (type === undefined || key === undefined || key === '') return null
  const label = text(raw['label']) ?? key
  const description = text(raw['description'])
  const showWhen = parseCondition(raw['showWhen'])
  const base = {
    key,
    label,
    ...(description !== undefined ? { description } : {}),
    ...(showWhen !== undefined ? { showWhen } : {}),
  }
  switch (type) {
    case 'text': {
      const placeholder = text(raw['placeholder'])
      return {
        ...base,
        kind: 'text',
        initial: initialOf(raw, ''),
        time: isClockPattern(text(raw['pattern'])),
        required: raw['required'] === true,
        ...(placeholder !== undefined ? { placeholder } : {}),
      }
    }
    case 'addon-action-button': {
      const button = parseAction(raw, key)
      return button === null ? { ...base, kind: 'unsupported', type, initial: undefined } : { ...base, label: button.label, kind: 'action', button, initial: undefined }
    }
    case 'textarea':
      return { ...base, kind: 'textarea', initial: initialOf(raw, '') }
    case 'node-path': {
      // A folder on a node, chosen in the folder sheet. One path is a string; a list is stored one
      // path per line (`lines`) or as a string array (the field type's default).
      const node = parsePathNode(raw['node'])
      if (raw['list'] !== true) return { ...base, kind: 'path', list: false, listStorage: 'lines', node, initial: initialOf(raw, '') }
      const listStorage = raw['listStorage'] === 'lines' ? 'lines' : 'array'
      return { ...base, kind: 'path', list: true, listStorage, node, initial: initialOf(raw, listStorage === 'lines' ? '' : []) }
    }
    case 'number': {
      const min = numberOf(raw['min'])
      const max = numberOf(raw['max'])
      const step = numberOf(raw['step'])
      const unit = text(raw['unit'])
      return {
        ...base,
        kind: 'number',
        initial: initialOf(raw, null),
        required: raw['required'] === true,
        ...(min !== undefined ? { min } : {}),
        ...(max !== undefined ? { max } : {}),
        ...(step !== undefined ? { step } : {}),
        ...(unit !== undefined ? { unit } : {}),
      }
    }
    case 'boolean':
      return { ...base, kind: 'boolean', initial: initialOf(raw, false) }
    case 'select':
      return { ...base, kind: 'select', initial: initialOf(raw, ''), options: parseOptions(raw['options']) }
    case 'multiselect':
      return {
        ...base,
        kind: 'multiselect',
        initial: initialOf(raw, []),
        options: parseOptions(raw['options']),
        creatable: raw['creatable'] === true,
      }
    case 'password':
      return { ...base, kind: 'secret', initial: secretView(raw['value']) }
    case 'info':
      return { ...base, kind: 'info', initial: undefined, content: text(raw['content']) ?? '', html: raw['format'] === 'html' }
    case 'editable-array': {
      const itemFields = fieldsOf(raw['itemFields'])
      const defaultItem = isRecord(raw['defaultItem']) ? raw['defaultItem'] : undefined
      const minRows = numberOf(raw['minRows'])
      const maxRows = numberOf(raw['maxRows'])
      const rowTitleTemplate = text(raw['rowTitleTemplate'])
      const addLabel = text(raw['addLabel'])
      const emptyMessage = text(raw['emptyMessage'])
      return {
        ...base,
        kind: 'array',
        initial: initialOf(raw, []),
        itemFields,
        itemIdKey: text(raw['itemIdKey']) ?? 'id',
        reorderable: raw['reorderable'] === true,
        fixedRows: raw['fixedRows'] === true,
        ...(defaultItem !== undefined ? { defaultItem } : {}),
        ...(minRows !== undefined ? { minRows } : {}),
        ...(maxRows !== undefined ? { maxRows } : {}),
        ...(rowTitleTemplate !== undefined ? { rowTitleTemplate } : {}),
        ...(addLabel !== undefined ? { addLabel } : {}),
        ...(emptyMessage !== undefined ? { emptyMessage } : {}),
      }
    }
    case 'node-select':
      // Not editable here, but a path field may browse the node it holds: keep what the hub served.
      return { ...base, kind: 'unsupported', type, initial: initialOf(raw, '') }
    default:
      return { ...base, kind: 'unsupported', type, initial: undefined }
  }
}

/**
 * A path field whose node is "the node another field holds" is bound to that sibling: an editable
 * sibling is read from the draft; a `node-select` (not editable here) gives the node the hub served,
 * unset meaning the hub as in the admin form; a missing sibling, or one that is not a node id, leaves
 * the node unknown — never a silent browse of the hub's disk.
 */
function bindPathNodes(fields: readonly SettingsField[]): readonly SettingsField[] {
  return fields.map((field) => {
    if (field.kind === 'array') return { ...field, itemFields: bindPathNodes(field.itemFields) }
    if (field.kind !== 'path' || field.node.kind !== 'field') return field
    const key = field.node.key
    const sibling = fields.find((other) => other.key === key)
    if (sibling === undefined) return { ...field, node: { kind: 'unknown', key } }
    if (isEditable(sibling)) return field
    if (sibling.kind !== 'unsupported' || sibling.type !== 'node-select' || typeof sibling.initial !== 'string') return { ...field, node: { kind: 'unknown', key } }
    return { ...field, node: sibling.initial === '' ? { kind: 'hub' } : { kind: 'fixed', nodeId: sibling.initial } }
  })
}

/** Layout fields (`group`, `sub-tabs`) carry their children flat: values are keyed by field key either way. */
function fieldsOf(raw: unknown): readonly SettingsField[] {
  if (!Array.isArray(raw)) return []
  const out: SettingsField[] = []
  for (const item of raw) {
    if (isRecord(item) && item['type'] === 'group') {
      out.push(...fieldsOf(item['fields']))
    } else if (isRecord(item) && item['type'] === 'sub-tabs' && Array.isArray(item['tabs'])) {
      for (const tab of item['tabs']) if (isRecord(tab)) out.push(...fieldsOf(tab['fields']))
    } else {
      const field = parseField(item)
      if (field !== null) out.push(field)
    }
  }
  return out
}

/** The hub's `getScopedSettings` answer as a field model; `null` when it is not a settings schema. */
export function parseSettingsSchema(raw: unknown): SettingsSchema | null {
  if (!isRecord(raw) || !Array.isArray(raw['sections'])) return null
  const sections: SettingsSection[] = []
  for (const section of raw['sections']) {
    if (!isRecord(section)) continue
    const id = text(section['id'])
    if (id === undefined) continue
    const description = text(section['description'])
    sections.push({
      id,
      title: text(section['title']) ?? id,
      ...(description !== undefined ? { description } : {}),
      fields: fieldsOf(section['fields']),
    })
  }
  // A node field may sit in another section of the same form: bind across all of them.
  const bound = new Map(bindPathNodes(sections.flatMap((section) => section.fields)).map((field) => [field.key, field]))
  return { sections: sections.map((section) => ({ ...section, fields: section.fields.map((field) => bound.get(field.key) ?? field) })) }
}

function isEditable(field: SettingsField): boolean {
  return field.kind !== 'info' && field.kind !== 'unsupported' && field.kind !== 'action'
}

/** Every editable field's served value, by key. */
export function initialValues(schema: SettingsSchema): SettingsValues {
  const out: Record<string, unknown> = {}
  for (const section of schema.sections) for (const field of section.fields) if (isEditable(field)) out[field.key] = field.initial
  return out
}

export function conditionHolds(condition: SettingsCondition, values: SettingsValues): boolean {
  const current = values[condition.field]
  if ('equals' in condition && !sameValue(current, condition.equals)) return false
  if ('notEquals' in condition && sameValue(current, condition.notEquals)) return false
  if (condition.in !== undefined && !condition.in.some((item) => sameValue(current, item))) return false
  if (condition.notIn !== undefined && condition.notIn.some((item) => sameValue(current, item))) return false
  if ('includes' in condition && !(Array.isArray(current) && current.some((item) => sameValue(item, condition.includes)))) return false
  if ('notIncludes' in condition && Array.isArray(current) && current.some((item) => sameValue(item, condition.notIncludes))) return false
  return true
}

export function fieldVisible(field: SettingsField, values: SettingsValues): boolean {
  return field.showWhen === undefined || conditionHolds(field.showWhen, values)
}

/** The one patch a Save sends: only keys whose draft differs from what the hub served. */
export function buildPatch(schema: SettingsSchema, initial: SettingsValues, draft: SettingsValues): Readonly<Record<string, unknown>> {
  const patch: Record<string, unknown> = {}
  for (const section of schema.sections) {
    for (const field of section.fields) {
      if (!isEditable(field) || !(field.key in draft)) continue
      const next = draft[field.key]
      if (field.kind === 'secret') {
        if (typeof next === 'string' && next !== '') patch[field.key] = next
        else if (isSecretClear(next)) patch[field.key] = SECRET_CLEAR
        continue
      }
      // An emptied optional number means "no change", as in the admin UI: `null` would be stored literally.
      if (field.kind === 'number' && (next === null || next === undefined)) continue
      if (!sameValue(next, initial[field.key])) patch[field.key] = next
    }
  }
  return patch
}

export function isSecretClear(value: unknown): boolean {
  return isRecord(value) && value['$secretClear'] === true
}

/**
 * What a stored value can be asked for by, from its view; `null` for none or a value from before the keychain. The view's
 * `v` is the number of its own format: nothing in a view tells one stored value from the next under the same reference.
 */
export function secretRef(view: unknown): string | null {
  if (!isRecord(view) || view['set'] !== true) return null
  const ref = view['$secret']
  return typeof ref === 'string' && ref !== '' ? ref : null
}

export type SecretState = 'set' | 'not-set' | 'will-change' | 'will-clear'

/** What a secret cell says about itself. The stored value never reaches the form, only whether one is set. */
export function secretState(initial: unknown, draft: unknown): SecretState {
  if (typeof draft === 'string' && draft !== '') return 'will-change'
  if (isSecretClear(draft)) return 'will-clear'
  return isRecord(initial) && initial['set'] === true ? 'set' : 'not-set'
}

export interface NumberBounds {
  readonly min?: number
  readonly max?: number
  readonly step?: number
  /** A required number cannot be emptied; an optional one can, and is then left out of the patch (no change). */
  readonly required?: boolean
}

export type NumberInput = { readonly ok: true; readonly value: number | null } | { readonly ok: false }

/** Same rules as the admin UI's number field: min, max and step bound the value, `required` forbids empty. */
export function parseNumberInput(raw: string, bounds: NumberBounds): NumberInput {
  const trimmed = raw.trim()
  if (trimmed === '') return bounds.required === true ? { ok: false } : { ok: true, value: null }
  const value = Number(trimmed)
  if (!Number.isFinite(value)) return { ok: false }
  if (bounds.min !== undefined && value < bounds.min) return { ok: false }
  if (bounds.max !== undefined && value > bounds.max) return { ok: false }
  if (bounds.step !== undefined && bounds.step > 0) {
    const steps = (value - (bounds.min ?? 0)) / bounds.step
    if (Math.abs(steps - Math.round(steps)) > 1e-9) return { ok: false }
  }
  return { ok: true, value }
}

export function moveRow(rows: readonly SettingsRow[], index: number, direction: -1 | 1): readonly SettingsRow[] {
  const target = index + direction
  if (index < 0 || index >= rows.length || target < 0 || target >= rows.length) return rows
  const next = [...rows]
  const moved = next[index]
  const other = next[target]
  if (moved === undefined || other === undefined) return rows
  next[index] = other
  next[target] = moved
  return next
}

/** The rows an array field holds: the records in `value`, anything else dropped. */
export function rowsOf(value: unknown): readonly SettingsRow[] {
  return Array.isArray(value) ? value.filter(isRecord) : []
}

/** The row the hub served for `row`: the one with the same id, else the one at the same position, else none. */
export function originalRowFor(originals: readonly SettingsRow[], row: SettingsRow, index: number, idKey: string): SettingsRow {
  const id = row[idKey]
  const byId = typeof id === 'string' && id !== '' ? originals.find((candidate) => candidate[idKey] === id) : undefined
  return byId ?? originals[index] ?? {}
}

export function addRow(rows: readonly SettingsRow[], rules: ArrayRowRules): readonly SettingsRow[] {
  if (rules.maxRows !== undefined && rows.length >= rules.maxRows) return rows
  return [...rows, { ...(rules.defaultItem ?? {}) }]
}

export function removeRow(rows: readonly SettingsRow[], index: number, minRows: number | undefined): readonly SettingsRow[] {
  if (index < 0 || index >= rows.length || rows.length <= (minRows ?? 0)) return rows
  return rows.filter((_, at) => at !== index)
}

export function replaceRow(rows: readonly SettingsRow[], index: number, row: SettingsRow): readonly SettingsRow[] {
  return rows.map((current, at) => (at === index ? row : current))
}

export interface RowTitleLabels {
  /** The heading of a row with no template, from its 1-based position. */
  readonly row: (position: number) => string
  /** What stands in for a template key the row has no value for. */
  readonly missing: string
}

/** A row's heading: the template resolved against the row, `labels.missing` for what is absent, else `labels.row(N)`. */
export function rowTitle(row: SettingsRow, index: number, template: string | undefined, labels: RowTitleLabels): string {
  if (template === undefined) return labels.row(index + 1)
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = row[key]
    return typeof value === 'string' && value !== '' ? value : typeof value === 'number' ? String(value) : labels.missing
  })
}

/** An `info` field's HTML as plain text: paragraphs and list items on their own lines, tags dropped. */
export function stripHtml(html: string): string {
  return html
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/?(p|ul|ol|div|br)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{2,}/g, '\n')
    .trim()
}
