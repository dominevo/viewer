/**
 * climate-part — what a newer hub says of a climate device for its page (planning#1422): the dial, what the device does,
 * the modes to start it in. Read and checked like the other parts: `undefined` = the hub has not said, and the web card stays.
 */
import type { HeroAction, HeroCall, HeroModel, HeroText } from '@dominevo/types'

import { isHeroText } from '../hero/hero-parse.js'
import { get, isHeroAction, isHeroCall, isNumber, listOf, partOf } from './page-parts.js'

/** The one id of the two setpoints together: one command, one failure, one value that was sent. */
export const BAND_ID = 'climate.band'

export interface Scale {
  readonly min: number
  readonly max: number
  readonly step: number
}
export interface ClimateTarget extends Scale {
  readonly value: number
  readonly call: HeroCall
  readonly valueArg: string
}
export interface BandEnds {
  readonly low: number
  readonly high: number
}
export interface ClimateBand extends Scale, BandEnds {
  /** `null` = the device reports the band and takes none. */
  readonly call: HeroCall | null
  readonly lowArg: string
  readonly highArg: string
}
export interface ClimatePart {
  readonly doing: HeroText | null
  readonly current: number | null
  readonly humidity: number | null
  /** Shown, never set from here. */
  readonly targetHumidity: number | null
  /** `ring` = a mode that moves towards no temperature. */
  readonly dial: 'stretch' | 'ring'
  /** The stretch is filled; else an outline: the device waits. */
  readonly works: boolean
  readonly target: ClimateTarget | null
  readonly band: ClimateBand | null
  readonly valve: { readonly position: number | null } | null
  /** Turning on starts one of these, and the device remembers none. */
  readonly startModes: readonly HeroAction[]
  /** Both commands of a device whose mode was not read. */
  readonly unread: { readonly turnOn: HeroAction; readonly turnOff: HeroAction } | null
  readonly precision: number | null
}

const isNumberOrNone = (value: unknown): value is number | null => value === null || isNumber(value)
const isText = (value: unknown): value is string => typeof value === 'string'
const isScale = (value: unknown): value is Scale => {
  const [min, max, step] = [get(value, 'min'), get(value, 'max'), get(value, 'step')]
  return isNumber(min) && isNumber(max) && isNumber(step) && max > min && step > 0
}
const isTarget = (value: unknown): value is ClimateTarget => isScale(value) && isNumber(get(value, 'value')) && isHeroCall(get(value, 'call')) && isText(get(value, 'valueArg'))
function isBand(value: unknown): value is ClimateBand {
  const call = get(value, 'call')
  return isScale(value) && isNumber(get(value, 'low')) && isNumber(get(value, 'high')) && (call === null || isHeroCall(call)) && isText(get(value, 'lowArg')) && isText(get(value, 'highArg'))
}
const isValve = (value: unknown): value is { readonly position: number | null } => isNumberOrNone(get(value, 'position'))
const isUnread = (value: unknown): value is NonNullable<ClimatePart['unread']> => isHeroAction(get(value, 'turnOn')) && isHeroAction(get(value, 'turnOff'))

export function statedClimate(model: HeroModel): ClimatePart | undefined {
  const part = partOf(model, 'climate')
  const [doing, current, humidity, targetHumidity, dial, works] = [get(part, 'doing'), get(part, 'current'), get(part, 'humidity'), get(part, 'targetHumidity'), get(part, 'dial'), get(part, 'works')]
  const [target, band, valve, unread, precision] = [get(part, 'target'), get(part, 'band'), get(part, 'valve'), get(part, 'unread'), get(part, 'precision')]
  const startModes = listOf(get(part, 'startModes'), isHeroAction)
  if (!(doing === null || isHeroText(doing)) || !isNumberOrNone(current) || !isNumberOrNone(humidity) || !isNumberOrNone(targetHumidity) || !isNumberOrNone(precision)) return undefined
  if ((dial !== 'stretch' && dial !== 'ring') || typeof works !== 'boolean' || startModes === null) return undefined
  if (!(target === null || isTarget(target)) || !(band === null || isBand(band)) || !(valve === null || isValve(valve)) || !(unread === null || isUnread(unread))) return undefined
  return { doing, current, humidity, targetHumidity, dial, works, target, band, valve, startModes, unread, precision }
}
