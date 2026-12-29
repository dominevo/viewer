/** armed-state-rule — whether a rule's `deviceState` gate passes only while the alarm is armed. The same words as the hub's `ruleGatedOnArmedState`. */
import { ruleGatedOnArmedState } from '@dominevo/types/client'

import type { NcConditions } from '../../data/notification-center.js'

/** Every state it waits for is an armed one. The gate passes on ANY of its states, so one other word is enough to lose this. */
export function onlyWhileArmed({ deviceState }: Pick<NcConditions, 'deviceState'>): boolean {
  if (deviceState === undefined || deviceState.states.length === 0) return false
  return deviceState.states.every((state) => ruleGatedOnArmedState({ conditions: { deviceState: { ...deviceState, states: [state] } } }))
}
