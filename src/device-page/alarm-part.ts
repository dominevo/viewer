/**
 * alarm-part — what a newer hub says of an alarm panel for its page (planning#1422): the modes it declares with Disarmed
 * among them, which one it is in, and whether it wants a code. Read and checked like the other parts: `undefined` = the
 * hub has not said, and the web card stays.
 */
import type { HeroAction, HeroModel, HeroText } from '@dominevo/types'

import { isHeroText } from '../hero/hero-parse.js'
import { get, isHeroAction, isNumber, listOf, partOf } from './page-parts.js'

const ACTIVITIES = ['unknown', 'disarmed', 'armed', 'arming', 'disarming', 'pending', 'triggered'] as const
export type AlarmActivity = (typeof ACTIVITIES)[number]

export interface AlarmModeChoice {
  readonly current: boolean
  readonly label: HeroText
  readonly action: HeroAction
}
export interface AlarmPart {
  readonly activity: AlarmActivity
  readonly since: number | null
  /** `null` = the panel does not say: a code is asked for. */
  readonly codeRequired: boolean | null
  readonly modes: readonly AlarmModeChoice[]
}

const isActivity = (value: unknown): value is AlarmActivity => ACTIVITIES.some((activity) => activity === value)
const isMode = (value: unknown): value is AlarmModeChoice => typeof get(value, 'current') === 'boolean' && isHeroText(get(value, 'label')) && isHeroAction(get(value, 'action'))

export function statedAlarm(model: HeroModel): AlarmPart | undefined {
  const part = partOf(model, 'alarm')
  const [activity, since, codeRequired] = [get(part, 'activity'), get(part, 'since'), get(part, 'codeRequired')]
  const modes = listOf(get(part, 'modes'), isMode)
  if (!isActivity(activity) || !(since === null || isNumber(since)) || !(codeRequired === null || typeof codeRequired === 'boolean') || modes === null) return undefined
  return { activity, since, codeRequired, modes }
}

/** It is on its way: no other mode is taken until it is there; it can still be disarmed. */
export const inTransition = ({ activity }: AlarmPart): boolean => activity === 'arming' || activity === 'disarming'

export const DISARM_ID = 'alarm.disarm'
