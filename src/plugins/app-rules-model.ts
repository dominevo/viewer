/**
 * app-rules-model — the notification rules of the apps as the hub's one door (`appRules`) answers them, read into typed
 * values, and what a change of one sends (planning#1504). No React here.
 *
 * Kinds and rules are read ONE BY ONE: one this app cannot read is left out, counted and logged by its ids (never its
 * settings), and the others stay usable. "Could not be read" is always its own value here: `null` targets, a `partial`
 * or `unavailable` source, a `null` answer. None of them is an empty list.
 */
import type { TFunction } from 'i18next'

import { log } from '../lib/logger.js'
import { isSecretClear, parseSettingsSchema, sameValue, type SettingsField } from './settings-form-model.js'

type Raw = Readonly<Record<string, unknown>>
export type RuleConfig = Readonly<Record<string, unknown>>

export interface AppRuleKind {
  readonly kindId: string
  readonly label: string
  /** A few words: a list shows them under the label. */
  readonly description?: string
  /** What the kind does in full, for the form, which then leaves `description` out. */
  readonly help?: string
  /** Who may have rules of this kind; absent: everyone. Only to be shown: the app that owns the rules refuses. Not `level`. */
  readonly audience?: 'everyone' | 'admin'
  readonly icon: string
  /** `admin`: a house rule, which belongs to nobody. */
  readonly level: 'personal' | 'admin'
  readonly houseRules?: 'admin' | 'readable'
  readonly cardinality: 'many' | 'one-per-person'
  readonly feature?: string
  /** The settings schema as declared; `parseSettingsSchema` reads its fields. */
  readonly form: Raw
  readonly defaults: RuleConfig
  readonly deviceFields?: readonly string[]
  readonly targetFields?: readonly string[]
  readonly canTest: boolean
  readonly canCreate: boolean
}

/** Where a rule sends. An empty `ids` means nobody; `not-shown`: somewhere this person is not told. */
export type AppRuleTargets =
  | { readonly kind: 'own-devices' }
  | { readonly kind: 'ids'; readonly ids: readonly string[] }
  | { readonly kind: 'not-shown' }

/** A destination a rule names, as it is now. One that is off receives nothing. */
export interface AppRuleKnownTarget {
  readonly id: string
  readonly label: string
  readonly enabled: boolean
}

/** How a rule is delivered, beside its settings. What is not said is what the kind does by itself. */
export interface AppRuleDelivery {
  /** Minutes the notification stays in front on the phone; 0: it does not. */
  readonly keepInFrontMin?: number
}

/** A rule as a change answers it: without the addon, which the caller named. */
export interface SourceRule {
  readonly id: string
  readonly kindId: string
  readonly name: string
  readonly enabled: boolean
  /** `null`: a house rule. */
  readonly ownerUserId: string | null
  readonly config: RuleConfig
  readonly rev: number
  readonly targets: AppRuleTargets
  /** Present: about every id of `targets`, and one that is missing here is gone. Absent: nothing is known of them. */
  readonly knownTargets?: readonly AppRuleKnownTarget[]
  readonly delivery?: AppRuleDelivery
  readonly summary?: string
  readonly readOnly?: boolean
  readonly lastSentAt?: number
  readonly createdAt: number
  readonly updatedAt: number
}

export interface AppRule extends SourceRule {
  readonly addonId: string
  /** Only for an administrator, when it is known. */
  readonly ownerName?: string
}

export type AppRuleStatus = 'ok' | 'partial' | 'unavailable'

export interface AppRuleSourceStatus {
  readonly addonId: string
  /** `partial`: some kinds or rules were left out, by the hub or here. `unavailable`: it did not answer. */
  readonly status: AppRuleStatus
  /** How many the HUB left out; `null` when it left some out and did not say how many. */
  readonly skipped: number | null
  /** How many THIS app could not read. */
  readonly skippedHere: number
  readonly skippedIds: readonly string[]
}

export interface AppRuleSource extends AppRuleSourceStatus {
  readonly kinds: readonly AppRuleKind[]
}

export interface AppRuleTargetOption {
  readonly id: string
  readonly label: string
  readonly kindId?: string
  /** Absent: not known, which is neither on nor off. */
  readonly enabled?: boolean
}

export interface AppRuleSources {
  readonly sources: readonly AppRuleSource[]
  /** What the owner may choose; it may lack some, so an id that is missing here is not gone. `null`: could not be read. */
  readonly targetOptions: readonly AppRuleTargetOption[] | null
  /** Unreadable entries that name no addon. */
  readonly unplaced: number
}

export interface AppRuleList {
  readonly rules: readonly AppRule[]
  readonly sources: readonly AppRuleSourceStatus[]
  readonly unplaced: number
}

/** One addon as a page shows it. */
export interface AppRuleSourceView {
  readonly addonId: string
  readonly status: AppRuleStatus
  /** With `partial`: how many were left out in all; `null` when that is not known. */
  readonly skipped: number | null
  /** For an administrator, the ids of the ones the hub left out. */
  readonly skippedIds: readonly string[]
  readonly kinds: readonly AppRuleKind[]
}

// ---- guards ----

function isRecord(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function isText(value: unknown): value is string {
  return typeof value === 'string'
}
function isId(value: unknown): value is string {
  return isText(value) && value !== ''
}
function isFlag(value: unknown): value is boolean {
  return typeof value === 'boolean'
}
function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}
function isIdList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every(isId)
}
/** An absent optional field is fine; one that is there and of another type is not. */
function maybe<T>(guard: (value: unknown) => value is T): (value: unknown) => value is T | undefined {
  return (value): value is T | undefined => value === undefined || guard(value)
}
const isMaybeText = maybe(isText)
const isMaybeId = maybe(isId)
const isMaybeFlag = maybe(isFlag)
const isMaybeInteger = maybe(isInteger)
const isMaybeIdList = maybe(isIdList)

function listOf(value: unknown): readonly unknown[] | null {
  return Array.isArray(value) ? value : null
}

function logLeftOut(what: 'kind' | 'rule' | 'source' | 'target' | 'known targets', addonId: string | null, id: unknown): void {
  log.warn('plugin', 'app rules: an entry could not be read and is left out', { addonId, what, id: isText(id) ? id : null })
}

// ---- kinds and sources ----

/** The settings fields of a form, flat: a `group` and `sub-tabs` only lay out their children. */
function rawFieldsOf(nodes: unknown): readonly Raw[] {
  return (listOf(nodes) ?? []).filter(isRecord).flatMap((node) => {
    if (node['type'] === 'group') return rawFieldsOf(node['fields'])
    if (node['type'] === 'sub-tabs') return (listOf(node['tabs']) ?? []).filter(isRecord).flatMap((tab) => rawFieldsOf(tab['fields']))
    return [node]
  })
}

function formFieldsOf(form: Raw): readonly Raw[] {
  return (listOf(form['sections']) ?? []).filter(isRecord).flatMap((section) => rawFieldsOf(section['fields']))
}

/** Every field key anywhere in a form, the ones of a list's rows included. */
function fieldKeysIn(node: unknown): readonly string[] {
  if (Array.isArray(node)) return node.flatMap(fieldKeysIn)
  if (!isRecord(node)) return []
  const own = isText(node['type']) && isText(node['key']) ? [node['key']] : []
  return [...own, ...Object.values(node).flatMap(fieldKeysIn)]
}

function isForm(value: unknown): value is Raw {
  const sections = isRecord(value) ? listOf(value['sections']) : null
  return sections !== null && sections.every((section) => isRecord(section) && isText(section['id']) && Array.isArray(section['fields']))
}

function readKind(raw: unknown): AppRuleKind | null {
  if (!isRecord(raw)) return null
  const { kindId, label, description, help, audience, icon, level, houseRules, cardinality, feature, form, defaults, deviceFields, targetFields, canTest, canCreate } = raw
  if (!isId(kindId) || !isId(label) || !isMaybeText(description) || !isMaybeText(help) || !isId(icon) || !isMaybeId(feature)) return null
  if (level !== 'personal' && level !== 'admin') return null
  if (audience !== undefined && audience !== 'everyone' && audience !== 'admin') return null
  if (houseRules !== undefined && houseRules !== 'admin' && houseRules !== 'readable') return null
  if (cardinality !== 'many' && cardinality !== 'one-per-person') return null
  if (!isForm(form) || !isRecord(defaults) || !isFlag(canTest) || !isFlag(canCreate)) return null
  if (!isMaybeIdList(deviceFields) || !isMaybeIdList(targetFields)) return null
  // A misspelt name would leave a device or a target field unknown to the form: the contract calls such a kind unreadable.
  const known = new Set([...Object.keys(defaults), ...fieldKeysIn(form)])
  if (![...(deviceFields ?? []), ...(targetFields ?? [])].every((name) => known.has(name))) return null
  return { kindId, label, description, help, audience, icon, level, houseRules, cardinality, feature, form, defaults, deviceFields, targetFields, canTest, canCreate }
}

function readStatus(raw: unknown): AppRuleSourceStatus | null {
  if (!isRecord(raw) || !isId(raw['addonId'])) return null
  const { addonId, status, skipped, skippedIds } = raw
  if (status !== 'ok' && status !== 'partial' && status !== 'unavailable') {
    log.warn('plugin', 'app rules: a source status this app does not know; read as unavailable', { addonId })
    return { addonId, status: 'unavailable', skipped: 0, skippedHere: 0, skippedIds: [] }
  }
  const count = isInteger(skipped) && skipped > 0 ? skipped : null
  return { addonId, status, skipped: status === 'partial' ? count : 0, skippedHere: 0, skippedIds: isIdList(skippedIds) ? skippedIds : [] }
}

function leavingOut<T extends AppRuleSourceStatus>(source: T, count: number): T {
  if (count === 0) return source
  return { ...source, status: source.status === 'ok' ? 'partial' : source.status, skippedHere: source.skippedHere + count }
}

function readSource(raw: unknown): AppRuleSource | null {
  const status = readStatus(raw)
  if (status === null || !isRecord(raw)) return null
  if (status.status === 'unavailable') return { ...status, kinds: [] }
  const entries = listOf(raw['kinds'])
  if (entries === null) {
    logLeftOut('source', status.addonId, null)
    return { ...status, status: 'unavailable', kinds: [] }
  }
  const kinds = entries.flatMap((entry) => {
    const kind = readKind(entry)
    if (kind === null) logLeftOut('kind', status.addonId, isRecord(entry) ? entry['kindId'] : null)
    return kind === null ? [] : [kind]
  })
  return { ...leavingOut(status, entries.length - kinds.length), kinds }
}

function readTargetOption(raw: unknown): AppRuleTargetOption | null {
  if (!isRecord(raw)) return null
  const { id, label, kindId, enabled } = raw
  if (!isId(id) || !isText(label) || !isMaybeText(kindId)) return null
  return { id, label, kindId, ...(isFlag(enabled) ? { enabled } : {}) }
}

/** One damaged choice makes the whole list unread: a shorter one would offer less than there is and not say so. */
function readTargetOptions(raw: unknown): readonly AppRuleTargetOption[] | null {
  const entries = listOf(raw)
  if (entries === null) return null
  const options = entries.map(readTargetOption).filter((option) => option !== null)
  if (options.length === entries.length) return options
  logLeftOut('target', null, null)
  return null
}

/** `appRules.listSources`; `null` when the answer is not one. */
export function readAppRuleSources(raw: unknown): AppRuleSources | null {
  const entries = isRecord(raw) ? listOf(raw['sources']) : null
  if (!isRecord(raw) || entries === null) return null
  const sources = entries.flatMap((entry) => {
    const source = readSource(entry)
    if (source === null) logLeftOut('source', null, null)
    return source === null ? [] : [source]
  })
  return { sources, targetOptions: readTargetOptions(raw['targetOptions']), unplaced: entries.length - sources.length }
}

// ---- rules ----

function readTargets(raw: unknown): AppRuleTargets | null {
  if (!isRecord(raw)) return null
  if (raw['kind'] === 'own-devices') return { kind: 'own-devices' }
  if (raw['kind'] === 'not-shown') return { kind: 'not-shown' }
  return raw['kind'] === 'ids' && isIdList(raw['ids']) ? { kind: 'ids', ids: raw['ids'] } : null
}

function isKnownTarget(value: unknown): value is AppRuleKnownTarget {
  return isRecord(value) && isId(value['id']) && isText(value['label']) && isFlag(value['enabled'])
}

/** One damaged entry makes them all absent: a target that is missing from the list is called gone. */
function readKnownTargets(raw: unknown, ruleId: string): Pick<SourceRule, 'knownTargets'> {
  if (raw === undefined) return {}
  const entries = listOf(raw)
  if (entries !== null && entries.every(isKnownTarget)) return { knownTargets: entries.map(({ id, label, enabled }) => ({ id, label, enabled })) }
  logLeftOut('known targets', null, ruleId)
  return {}
}

/** A value this app cannot read is left out, as if the rule did not say: it never costs the rule. */
function readDelivery(raw: unknown): Pick<SourceRule, 'delivery'> {
  if (!isRecord(raw)) return {}
  const { keepInFrontMin } = raw
  return { delivery: isInteger(keepInFrontMin) && keepInFrontMin >= 0 ? { keepInFrontMin } : {} }
}

function readSourceRule(raw: unknown): SourceRule | null {
  if (!isRecord(raw)) return null
  const { id, kindId, name, enabled, ownerUserId, config, rev, summary, readOnly, lastSentAt, createdAt, updatedAt } = raw
  const targets = readTargets(raw['targets'])
  if (targets === null || !isId(id) || !isId(kindId) || !isText(name) || !isFlag(enabled) || !isRecord(config)) return null
  if (ownerUserId !== null && !isId(ownerUserId)) return null
  if (!isInteger(rev) || rev < 0 || !isInteger(createdAt) || !isInteger(updatedAt)) return null
  if (!isMaybeText(summary) || !isMaybeFlag(readOnly) || !isMaybeInteger(lastSentAt)) return null
  return { id, kindId, name, enabled, ownerUserId, config, rev, targets, ...readKnownTargets(raw['knownTargets'], id), ...readDelivery(raw['delivery']), summary, readOnly, lastSentAt, createdAt, updatedAt }
}

function readRule(raw: unknown): AppRule | null {
  const rule = readSourceRule(raw)
  if (rule === null || !isRecord(raw)) return null
  const { addonId, ownerName } = raw
  return isId(addonId) && isMaybeText(ownerName) ? { ...rule, addonId, ownerName } : null
}

/** `appRules.list`; `null` when the answer is not one, which is never "no rules". */
export function readAppRuleList(raw: unknown): AppRuleList | null {
  if (!isRecord(raw)) return null
  const rawRules = listOf(raw['rules'])
  const rawSources = listOf(raw['sources'])
  if (rawRules === null || rawSources === null) return null
  const read = rawRules.map((entry) => ({ entry, rule: readRule(entry) }))
  /** The addon of every rule left out; `null` when it names none. */
  const leftOut = read
    .filter(({ rule }) => rule === null)
    .map(({ entry }) => {
      const { addonId, id } = isRecord(entry) ? entry : { addonId: null, id: null }
      const owner = isId(addonId) ? addonId : null
      logLeftOut('rule', owner, id)
      return owner
    })
  const statuses = rawSources.flatMap((entry) => {
    const status = readStatus(entry)
    if (status === null) logLeftOut('source', null, null)
    return status === null ? [] : [status]
  })
  const named = new Set(statuses.map((status) => status.addonId))
  const unnamed = [...new Set(leftOut)].flatMap((addonId): readonly AppRuleSourceStatus[] =>
    addonId === null || named.has(addonId) ? [] : [{ addonId, status: 'ok', skipped: 0, skippedHere: 0, skippedIds: [] }],
  )
  return {
    rules: read.flatMap(({ rule }) => (rule === null ? [] : [rule])),
    sources: [...statuses, ...unnamed].map((status) => leavingOut(status, leftOut.filter((addonId) => addonId === status.addonId).length)),
    unplaced: rawSources.length - statuses.length + leftOut.filter((addonId) => addonId === null).length,
  }
}

const WORSE: Readonly<Record<AppRuleStatus, number>> = { ok: 0, partial: 1, unavailable: 2 }

/**
 * One entry per addon out of the two reads, with the worse status. The hub counts the kinds it left out in BOTH answers,
 * so its two counts are not added; what this app left out of each is.
 */
export function mergeSources(list: readonly AppRuleSourceStatus[], sources: readonly AppRuleSource[]): readonly AppRuleSourceView[] {
  const addonIds = [...new Set([...sources, ...list].map((source) => source.addonId))]
  return addonIds.map((addonId) => {
    const offered = sources.find((source) => source.addonId === addonId)
    const both = [list.find((source) => source.addonId === addonId), offered].filter((source) => source !== undefined)
    const status = both.reduce<AppRuleStatus>((worst, source) => (WORSE[source.status] > WORSE[worst] ? source.status : worst), 'ok')
    const byHub = both.map((source) => source.skipped)
    const here = both.reduce((sum, source) => sum + source.skippedHere, 0)
    return {
      addonId,
      status,
      skipped: byHub.includes(null) ? null : Math.max(0, ...byHub.filter((count) => count !== null)) + here,
      skippedIds: [...new Set(both.flatMap((source) => source.skippedIds))],
      kinds: offered?.kinds ?? [],
    }
  })
}

// ---- the answer of a change ----

/** The refusals a screen treats apart; every other one is `other`, with the hub's message. */
export type RuleRefusalReason = 'target-not-allowed' | 'read-only' | 'rule-unreadable' | 'other'

export type RuleOutcome =
  /** The hub holds this rule now. */
  | { readonly kind: 'saved'; readonly rule: SourceRule }
  /** Done, and there is no rule to show for it. */
  | { readonly kind: 'done' }
  /** Not saved. Messages by form field (dotted for a nested one). */
  | { readonly kind: 'invalid'; readonly issues: ReadonlyMap<string, readonly string[]> }
  /** Not saved: the rule changed meanwhile, and this is what the hub holds. */
  | { readonly kind: 'conflict'; readonly rule: SourceRule }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'refused'; readonly reason: 'device-not-visible'; readonly code: string; readonly message: string; readonly deviceIds: readonly number[] }
  | { readonly kind: 'refused'; readonly reason: RuleRefusalReason; readonly code: string; readonly message: string }
  /** The call failed, was not sent, or its answer cannot be read: whether the hub took the change is not known. */
  | { readonly kind: 'no-answer' }

export const NO_ANSWER: RuleOutcome = { kind: 'no-answer' }

function issuesOf(raw: unknown): ReadonlyMap<string, readonly string[]> {
  return (listOf(raw) ?? []).filter(isRecord).reduce<ReadonlyMap<string, readonly string[]>>((issues, { path, message }) => {
    return isText(path) && isText(message) ? new Map([...issues, [path, [...(issues.get(path) ?? []), message]]]) : issues
  }, new Map())
}

function refusalOf({ code: rawCode, message: rawMessage, deviceIds }: Raw): RuleOutcome {
  const code = isText(rawCode) ? rawCode : ''
  const message = isText(rawMessage) ? rawMessage : ''
  switch (code) {
    case 'device-not-visible':
      return { kind: 'refused', reason: code, code, message, deviceIds: (listOf(deviceIds) ?? []).filter(isInteger) }
    case 'target-not-allowed':
    case 'read-only':
    case 'rule-unreadable':
      return { kind: 'refused', reason: code, code, message }
    default:
      return { kind: 'refused', reason: 'other', code, message }
  }
}

/** What the hub answered to a change (`RuleChangeResult`), one outcome per answer. */
export function changeOutcome(raw: unknown): RuleOutcome {
  const status = isRecord(raw) ? raw['status'] : undefined
  if (isRecord(raw)) {
    if (status === 'done' || status === 'not-found') return { kind: status }
    if (status === 'invalid') return { kind: 'invalid', issues: issuesOf(raw['issues']) }
    if (status === 'refused') return refusalOf(raw)
    const rule = status === 'saved' || status === 'conflict' ? readSourceRule(raw['rule']) : null
    if (rule !== null && (status === 'saved' || status === 'conflict')) return { kind: status, rule }
  }
  log.warn('plugin', 'app rules: the answer to a change could not be read', { status: isText(status) ? status : null })
  return NO_ANSWER
}

// ---- the form of a rule ----

const TARGET_FIELD_TYPE = 'notification-target-multiselect'

/** How a field is drawn: `target` picks notification targets, `times` a list of send times, `plain` by its settings kind. */
export type RuleFieldDraw = 'target' | 'times' | 'plain' | 'unsupported'

export interface RuleFormField {
  readonly key: string
  readonly required: boolean
  readonly draw: RuleFieldDraw
  /** The most values that may be chosen. */
  readonly maxItems?: number
  readonly field: SettingsField
}

export interface RuleFormSection {
  readonly id: string
  readonly title: string
  readonly fields: readonly RuleFormField[]
}

function drawOf(kind: AppRuleKind, raw: Raw, field: SettingsField): RuleFieldDraw {
  if (raw['type'] === TARGET_FIELD_TYPE || kind.targetFields?.includes(field.key) === true) return 'target'
  if (raw['type'] === 'schedule' && raw['mode'] === 'times') return 'times'
  // A rule is stored, never run: an action button has no place in it.
  return field.kind === 'unsupported' || field.kind === 'action' ? 'unsupported' : 'plain'
}

/**
 * The form of a kind, every field in order. A target field is known by its type, or because the kind names it in
 * `targetFields`; a schedule is drawn only in its `times` mode.
 */
export function ruleFormSections(kind: AppRuleKind): readonly RuleFormSection[] {
  const rawByKey = new Map(formFieldsOf(kind.form).flatMap((raw): readonly (readonly [string, Raw])[] => (isId(raw['key']) ? [[raw['key'], raw]] : [])))
  return (parseSettingsSchema(kind.form)?.sections ?? []).map(({ id, title, fields }) => ({
    id,
    title,
    fields: fields.map((field) => {
      const raw = rawByKey.get(field.key) ?? {}
      const { maxItems } = raw
      return { key: field.key, required: raw['required'] === true, draw: drawOf(kind, raw, field), ...(isInteger(maxItems) ? { maxItems } : {}), field }
    }),
  }))
}

/** The fields that hold a setting this app can change. */
export function ruleFormFields(kind: AppRuleKind): readonly RuleFormField[] {
  return ruleFormSections(kind)
    .flatMap((section) => section.fields)
    .filter(({ draw, field }) => draw !== 'unsupported' && field.kind !== 'info')
}

/** What each drawn field shows: the stored value (`stored: null`: a new rule, from the kind's defaults), else the field's own default. */
export function ruleFormValues(kind: AppRuleKind, stored: RuleConfig | null): RuleConfig {
  const base = stored ?? kind.defaults
  return Object.fromEntries(ruleFormFields(kind).map(({ key, draw, field }) => [key, base[key] ?? (draw === 'target' ? [] : (field.initial ?? null))]))
}

function holdsNotShown(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(holdsNotShown)
  return isRecord(value) && (value['kind'] === 'not-shown' || Object.values(value).some(holdsNotShown))
}

/** `config` without the keys that hold `not-shown`: it says what a reader is not told, and is no choice of targets. */
export function withoutNotShown(config: RuleConfig): RuleConfig {
  return Object.fromEntries(Object.entries(config).filter(([, value]) => !holdsNotShown(value)))
}

/**
 * The `config` a save sends: only the drawn fields whose draft differs from what is stored, so the hub keeps every other
 * key. `null` clears an optional field that holds something; an emptied REQUIRED field is not sent, the form refuses it.
 */
export function configPatch(kind: AppRuleKind, stored: RuleConfig | null, draft: RuleConfig): RuleConfig {
  const base = stored ?? kind.defaults
  const shown = ruleFormValues(kind, stored)
  const changed = ruleFormFields(kind).flatMap(({ key, required, field }): readonly (readonly [string, unknown])[] => {
    if (!(key in draft)) return []
    const next = field.kind === 'secret' && isSecretClear(draft[key]) ? null : (draft[key] ?? null)
    if (next === null) return required || (base[key] ?? null) === null ? [] : [[key, null]]
    // An empty secret means "keep the stored one"; its view is never sent back.
    if (field.kind === 'secret') return isId(next) ? [[key, next]] : []
    return sameValue(next, shown[key]) ? [] : [[key, next]]
  })
  return withoutNotShown(Object.fromEntries(changed))
}

/**
 * Every setting of the rule as the form holds it: what a test sends, because the hub fills a missing one from the kind's
 * defaults and not from the stored rule. A secret nobody typed again is left out: only its view is known here.
 */
export function fullConfig(kind: AppRuleKind, stored: RuleConfig | null, draft: RuleConfig): RuleConfig {
  const fields = ruleFormFields(kind)
  const drafted = Object.fromEntries(fields.flatMap(({ key }) => (key in draft ? [[key, draft[key]]] : [])))
  const secrets = new Set(fields.flatMap(({ key, field }) => (field.kind === 'secret' ? [key] : [])))
  const held = Object.entries({ ...(stored ?? kind.defaults), ...drafted }).filter(([key, value]) => (value ?? null) !== null && (!secrets.has(key) || isId(value)))
  return withoutNotShown(Object.fromEntries(held))
}

// ---- where a rule sends, in words ----

export interface TargetsText {
  readonly text: string
  readonly hint?: string
  /** Chosen, and the hub says that they do not exist any more. They stay chosen until the person removes them. */
  readonly goneIds: readonly string[]
  /** The rule reaches nobody (`NothingSentText` draws it as a warning). */
  readonly sendsNothing?: true
}

/** What `targetsText` needs when it words ONE field of a form, whose choice may not be saved yet. */
export interface DraftTargets {
  /** The stored destinations: the hub's word is about these, never about one that is picked and not saved. */
  readonly storedIds: readonly string[]
  /** Every destination the rule would have, the ones of its other fields included. */
  readonly ruleIds: readonly string[]
}

function idsIn(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter(isId) : []
}

/** `stored` and `values`: the settings of the form as the hub holds them, and as they are now. */
export function draftTargets(kind: AppRuleKind, rule: SourceRule | null, stored: RuleConfig, values: RuleConfig): DraftTargets {
  const keys = ruleFormFields(kind).flatMap(({ key, draw }) => (draw === 'target' ? [key] : []))
  const storedIds = rule?.targets.kind === 'ids' ? rule.targets.ids : []
  const inForm = new Set(keys.flatMap((key) => idsIn(stored[key])))
  // The rule keeps the ones that no field of this form holds.
  return { storedIds, ruleIds: [...storedIds.filter((id) => !inForm.has(id)), ...keys.flatMap((key) => idsIn(values[key]))] }
}

/** A chosen destination. `unknown`: neither the choices nor the hub's word about the rule name it, which does not make it gone. */
type ChosenTarget =
  | { readonly state: 'named'; readonly id: string; readonly label: string; readonly enabled?: boolean }
  | { readonly state: 'gone' | 'unknown'; readonly id: string }

/**
 * `known` is about `judgedIds` alone. One of those that is missing there is gone, whatever the choices say: they are
 * another read and may be older.
 */
function chosenTargets(
  ids: readonly string[],
  options: readonly AppRuleTargetOption[],
  known: readonly AppRuleKnownTarget[] | undefined,
  judgedIds: readonly string[],
): readonly ChosenTarget[] {
  return ids.map((id) => {
    const offered = options.find((option) => option.id === id)
    const held = known?.find((target) => target.id === id)
    if (known !== undefined && held === undefined && judgedIds.includes(id)) return { state: 'gone', id }
    const label = offered?.label ?? held?.label
    // The hub's word about the rule decides whether it reaches anybody, so it goes before the choices here.
    if (label !== undefined) return { state: 'named', id, label, enabled: held?.enabled ?? offered?.enabled }
    return { state: 'unknown', id }
  })
}

function receivesNothing(target: ChosenTarget): boolean {
  return target.state === 'gone' || (target.state === 'named' && target.enabled === false)
}

/** A destination's name, and that it is off when that is known. */
function targetLabel(t: TFunction, label: string, enabled: boolean | undefined): string {
  return enabled === false ? t('v2.appRules.targetOff', { name: label }) : label
}

/**
 * `isMine`: the rule belongs to the person who reads this. Somebody else's devices are "their", never "my".
 * `known`: the rule's `knownTargets`; without it nothing is called gone. `draft`: `targets` is one field of a form;
 * absent, it is the whole rule as stored.
 */
export function targetsText(
  t: TFunction,
  targets: AppRuleTargets,
  options: readonly AppRuleTargetOption[] | null,
  isMine: boolean,
  known?: readonly AppRuleKnownTarget[],
  draft?: DraftTargets,
): TargetsText {
  if (targets.kind === 'own-devices') {
    return isMine
      ? { text: t('v2.appRules.ownDevices'), hint: t('v2.appRules.ownDevicesHint'), goneIds: [] }
      : { text: t('v2.appRules.theirDevices'), hint: t('v2.appRules.theirDevicesHint'), goneIds: [] }
  }
  if (targets.kind === 'not-shown') return { text: t('v2.appRules.targetsNotShown'), goneIds: [] }
  if (targets.ids.length === 0) return { text: t('v2.appRules.targetsNobody'), goneIds: [], sendsNothing: true }
  const stateOf = (ids: readonly string[]): readonly ChosenTarget[] => chosenTargets(ids, options ?? [], known, draft?.storedIds ?? targets.ids)
  const chosen = stateOf(targets.ids)
  const goneIds = chosen.flatMap((target) => (target.state === 'gone' ? [target.id] : []))
  const unknown = chosen.filter((target) => target.state === 'unknown').length
  if (options === null && unknown > 0) return { text: t('v2.appRules.targetsUnread'), goneIds }
  const names = [
    ...chosen.flatMap((target) => (target.state === 'named' ? [targetLabel(t, target.label, target.enabled)] : [])),
    ...(unknown > 0 ? [t('v2.appRules.targetsUnknown', { count: unknown })] : []),
    ...(goneIds.length > 0 ? [t('v2.appRules.targetsGone', { count: goneIds.length })] : []),
  ].join(', ')
  const reachesNobody = known !== undefined && chosen.every(receivesNothing) && stateOf(draft?.ruleIds ?? []).every(receivesNothing)
  return reachesNobody ? { text: t('v2.appRules.targetsNoneReceive', { names }), goneIds, sendsNothing: true } : { text: names, goneIds }
}

export interface TargetChoice {
  readonly value: string
  readonly label: string
}

/** What the picker of a destination field lists: the choices, then the chosen ones they lack. Parameters as in `targetsText`. */
export function targetChoices(
  t: TFunction,
  chosenIds: readonly string[],
  options: readonly AppRuleTargetOption[],
  known: readonly AppRuleKnownTarget[] | undefined,
  judgedIds: readonly string[],
): readonly TargetChoice[] {
  const offered = new Set(options.map((option) => option.id))
  const ids = [...offered, ...chosenIds.filter((id) => !offered.has(id))]
  return chosenTargets(ids, options, known, judgedIds).map((target) => ({
    value: target.id,
    label: target.state === 'named' ? targetLabel(t, target.label, target.enabled) : t(target.state === 'gone' ? 'v2.appRules.optionGone' : 'v2.appRules.optionUnknown'),
  }))
}
