/**
 * armed-state-rule — a rule whose `deviceState` gate names an `armed_*` state sets the alarm off by
 * itself when it matches: no Action is needed on the hub, so its conditions alone say it.
 *
 * TEMPORARY: `ruleAutoTriggersAlarm` of `@dominevo/types` is the hub's own answer, and replaces
 * `namesArmedState` once `@dominevo/types/client` exports it. Until then this is the same test on
 * the same words: trimmed, lower case, by prefix.
 */
import type { NcConditions } from '../../data/notification-center.js'

const ARMED_WORD_PREFIX = 'armed_'

type DeviceStateGate = Pick<NcConditions, 'deviceState'>

const isArmedWord = (state: string): boolean => state.trim().toLowerCase().startsWith(ARMED_WORD_PREFIX)

/** The rule sets the alarm off when it matches. */
export function namesArmedState(conditions: DeviceStateGate): boolean {
  return (conditions.deviceState?.states ?? []).some(isArmedWord)
}

/** Every state it waits for is an armed one. The gate passes on ANY of its states, so one other word is enough to lose this. */
export function onlyWhileArmed(conditions: DeviceStateGate): boolean {
  const states = conditions.deviceState?.states ?? []
  return states.length > 0 && states.every(isArmedWord)
}
