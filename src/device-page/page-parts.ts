/**
 * page-parts — the parts a newer hub sends for the device page alone, in the hero model's `page` (planning#1422). The
 * published types do not declare the field yet, so each part is read and checked here. `undefined` = the hub has not said:
 * `native-page` then keeps the web card, so a person never loses what only that card can do.
 */
import type { HeroAction, HeroCall, HeroModel, HeroText } from '@dominevo/types'

import { isHeroText } from '../hero/hero-parse.js'

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null

export function partOf(model: HeroModel, name: string): unknown {
  const page: unknown = Reflect.get(model, 'page')
  return isObject(page) ? Reflect.get(page, name) : undefined
}

const CONFIRMS: readonly unknown[] = [null, 'press', 'off-while-running']

export function isHeroCall(value: unknown): value is HeroCall {
  return isObject(value) && typeof Reflect.get(value, 'cap') === 'string' && typeof Reflect.get(value, 'method') === 'string' && isObject(Reflect.get(value, 'args'))
}

export function isHeroAction(value: unknown): value is HeroAction {
  if (!isObject(value)) return false
  return (
    typeof Reflect.get(value, 'id') === 'string' &&
    typeof Reflect.get(value, 'icon') === 'string' &&
    isHeroText(Reflect.get(value, 'label')) &&
    CONFIRMS.includes(Reflect.get(value, 'confirm')) &&
    isHeroCall(Reflect.get(value, 'call'))
  )
}

/** The switch cuts and restores its own output in one command; `null` = the hub says it cannot. */
export function statedPowerCycle(model: HeroModel): HeroAction | null | undefined {
  const part = partOf(model, 'powerCycle')
  return part === null || isHeroAction(part) ? part : undefined
}

/** Since when the device's own switch is on or off, or a control holds its value; `null` = not known, or its state is not. */
export function statedSince(model: HeroModel): number | null {
  if (model.type !== 'control' && (model.ownPower?.source !== 'switch' || model.ownPower.on === null)) return null
  const at = partOf(model, 'since')
  return typeof at === 'number' && at > 0 ? at : null
}

export const get = (value: unknown, key: string): unknown => (isObject(value) ? Reflect.get(value, key) : undefined)
export const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isActionOrNone = (value: unknown): value is HeroAction | null => value === null || isHeroAction(value)

/** Every entry read, or `null` when one cannot be: a shorter list would hide a choice. */
export function listOf<T>(value: unknown, isEntry: (entry: unknown) => entry is T): readonly T[] | null {
  return Array.isArray(value) && value.every(isEntry) ? value : null
}

export interface Rgb {
  readonly r: number
  readonly g: number
  readonly b: number
}
export interface LightColor {
  readonly rgb: Rgb
  readonly call: HeroCall
}
export interface LightWhite {
  readonly kelvin: number | null
  readonly min: number
  readonly max: number
  readonly step: number
  readonly call: HeroCall
  readonly valueArg: string
}
export interface LightPart {
  readonly current: Rgb | null
  readonly colors: readonly LightColor[]
  readonly white: LightWhite | null
}

const isRgb = (value: unknown): value is Rgb => ['r', 'g', 'b'].every((channel) => isNumber(get(value, channel)))
const isLightColor = (value: unknown): value is LightColor => isRgb(get(value, 'rgb')) && isHeroCall(get(value, 'call'))
function isWhite(value: unknown): value is LightWhite {
  const kelvin = get(value, 'kelvin')
  return ['min', 'max', 'step'].every((key) => isNumber(get(value, key))) && (kelvin === null || isNumber(kelvin)) && isHeroCall(get(value, 'call')) && typeof get(value, 'valueArg') === 'string'
}

/** The colours and the white the lamp takes. */
export function statedLight(model: HeroModel): LightPart | undefined {
  const part = partOf(model, 'light')
  const colors = listOf(get(part, 'colors'), isLightColor)
  const white = get(part, 'white')
  const current = get(part, 'current')
  if (colors === null || !(white === null || isWhite(white)) || !(current === null || isRgb(current))) return undefined
  return { current, colors, white }
}

export interface LockPart {
  /** The contact linked as this lock's door, when this person may see it; `open` is `null` when it has not said. */
  readonly door: { readonly deviceId: number | null; readonly name: string; readonly open: boolean | null } | null
  readonly doorOpen: boolean
  readonly latch: HeroAction | null
}

export function statedLock(model: HeroModel): LockPart | undefined {
  const part = partOf(model, 'lock')
  const door = get(part, 'door')
  const doorOpen = get(part, 'doorOpen')
  const latch = get(part, 'latch')
  if (typeof doorOpen !== 'boolean' || !isActionOrNone(latch)) return undefined
  if (door === null) return { door, doorOpen, latch }
  const name = get(door, 'name')
  const open = get(door, 'open')
  const deviceId = get(door, 'deviceId')
  return typeof name === 'string' && (open === null || typeof open === 'boolean') ? { door: { deviceId: isNumber(deviceId) ? deviceId : null, name, open }, doorOpen, latch } : undefined
}

/** How the device's own number is shown: `value * scale + offset`, in `unit`; a step takes the scale alone. */
export interface Reading {
  readonly unit: string | null
  readonly scale: number
  readonly offset: number
}
export interface ControlPart {
  /** One reading per choice of the person; `by` is the choice that decides. `null` = the value is not a number. */
  readonly reads: { readonly by: 'temperature' | 'system'; readonly metric: Reading; readonly imperial: Reading } | null
  /** The decimals it is shown with; `null` = as many as it needs. */
  readonly precision: number | null
}

const isReading = (value: unknown): value is Reading => {
  const unit = get(value, 'unit')
  return (unit === null || typeof unit === 'string') && isNumber(get(value, 'scale')) && get(value, 'scale') !== 0 && isNumber(get(value, 'offset'))
}

/** `undefined` also for a date or a time: the web card has their editor, this page does not. */
export function statedControl(model: HeroModel): ControlPart | undefined {
  const part = partOf(model, 'control')
  const reads = get(part, 'reads')
  const stated = get(part, 'precision')
  const precision = isNumber(stated) && stated >= 0 ? Math.min(20, Math.round(stated)) : null
  if (get(part, 'dateTime') !== null) return undefined
  if (reads === null) return { reads, precision }
  const by = get(reads, 'by')
  const metric = get(reads, 'metric')
  const imperial = get(reads, 'imperial')
  return (by === 'temperature' || by === 'system') && isReading(metric) && isReading(imperial) ? { reads: { by, metric, imperial }, precision } : undefined
}

export interface SavedPreset {
  readonly id: string
  readonly name: string
  readonly call: HeroCall
}

const isSavedPreset = (value: unknown): value is SavedPreset => typeof get(value, 'id') === 'string' && typeof get(value, 'name') === 'string' && isHeroCall(get(value, 'call'))

/** The presets a person saved for this fan. */
export function statedSavedPresets(model: HeroModel): readonly SavedPreset[] | undefined {
  return listOf(get(partOf(model, 'fan'), 'saved'), isSavedPreset) ?? undefined
}

export interface SirenAmount {
  /** The argument of the sounding command. */
  readonly arg: string
  readonly values: readonly number[]
}
export interface SirenPart {
  readonly sounding: boolean | null
  readonly title: HeroText
  readonly endsAt: number | null
  readonly estimated: boolean
  readonly sound: HeroAction | null
  readonly stop: HeroAction | null
  readonly amounts: readonly SirenAmount[]
}

const AMOUNT_ARGS: readonly unknown[] = ['durationSeconds', 'plays']
const isAmount = (value: unknown): value is SirenAmount => AMOUNT_ARGS.includes(get(value, 'arg')) && listOf(get(value, 'values'), isNumber) !== null

export function statedSiren(model: HeroModel): SirenPart | undefined {
  const part = partOf(model, 'siren')
  const sounding = get(part, 'sounding')
  const title = get(part, 'title')
  const endsAt = get(part, 'endsAt')
  const sound = get(part, 'sound')
  const stop = get(part, 'stop')
  const amounts = listOf(get(part, 'amounts'), isAmount)
  if (!(sounding === null || typeof sounding === 'boolean') || !isHeroText(title) || !(endsAt === null || isNumber(endsAt))) return undefined
  if (!isActionOrNone(sound) || !isActionOrNone(stop) || amounts === null) return undefined
  return { sounding, title, endsAt, estimated: get(part, 'estimated') === true, sound, stop, amounts }
}
