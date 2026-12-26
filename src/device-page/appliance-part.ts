/**
 * appliance-part — what a newer hub says of a dishwasher, a washer or a dryer for its page (planning#1422): where the cycle
 * is, what the machine takes now and why it would refuse. Read and checked like the other parts: `undefined` = the hub has
 * not said, and the web card stays.
 */
import type { HeroAction, HeroCall, HeroModel, HeroText } from '@dominevo/types'

import { isHeroText } from '../hero/hero-parse.js'
import { get, isHeroAction, isHeroCall, isNumber, listOf, partOf } from './page-parts.js'

const PHASES = ['idle', 'run', 'pause', 'done', 'off', 'error', 'unknown'] as const
export type AppliancePhase = (typeof PHASES)[number]

export interface ApplianceProgram {
  readonly options: readonly { readonly id: string; readonly label: string }[]
  readonly selected: string | null
  /** `null` = it takes no other programme now. */
  readonly call: HeroCall | null
  readonly valueArg: string
}
export interface AppliancePower {
  readonly on: boolean | null
  readonly turnOn: HeroAction
  readonly turnOff: HeroAction
}
export interface AppliancePart {
  readonly phase: AppliancePhase
  readonly title: HeroText
  readonly since: number | null
  readonly program: ApplianceProgram | null
  readonly commands: readonly HeroAction[]
  /** Why it refuses a start or a resume; `null` = it does not say that it would. */
  readonly startBlocked: HeroText | null
  readonly startsIn: HeroText | null
  readonly progress: number | null
  /** The machine's own power, apart from a plug that feeds it. */
  readonly power: AppliancePower | null
}

const isPhase = (value: unknown): value is AppliancePhase => PHASES.some((phase) => phase === value)
const isNumberOrNone = (value: unknown): value is number | null => value === null || isNumber(value)
const isTextOrNone = (value: unknown): value is HeroText | null => value === null || isHeroText(value)
const isOption = (value: unknown): value is ApplianceProgram['options'][number] => typeof get(value, 'id') === 'string' && typeof get(value, 'label') === 'string'
function isProgram(value: unknown): value is ApplianceProgram {
  const [selected, call] = [get(value, 'selected'), get(value, 'call')]
  return listOf(get(value, 'options'), isOption) !== null && (selected === null || typeof selected === 'string') && (call === null || isHeroCall(call)) && typeof get(value, 'valueArg') === 'string'
}
function isPower(value: unknown): value is AppliancePower {
  const on = get(value, 'on')
  return (on === null || typeof on === 'boolean') && isHeroAction(get(value, 'turnOn')) && isHeroAction(get(value, 'turnOff'))
}

export function statedAppliance(model: HeroModel): AppliancePart | undefined {
  const part = partOf(model, 'appliance')
  const [phase, title, since, program] = [get(part, 'phase'), get(part, 'title'), get(part, 'since'), get(part, 'program')]
  const [startBlocked, startsIn, progress, power] = [get(part, 'startBlocked'), get(part, 'startsIn'), get(part, 'progress'), get(part, 'power')]
  const commands = listOf(get(part, 'commands'), isHeroAction)
  if (!isPhase(phase) || !isHeroText(title) || commands === null || !isNumberOrNone(since) || !isNumberOrNone(progress)) return undefined
  if (!isTextOrNone(startBlocked) || !isTextOrNone(startsIn) || !(program === null || isProgram(program)) || !(power === null || isPower(power))) return undefined
  return { phase, title, since, program, commands, startBlocked, startsIn, progress, power }
}

/** A cycle that a cut of the power would end. */
export const inCycle = ({ phase }: AppliancePart): boolean => phase === 'run' || phase === 'pause'
