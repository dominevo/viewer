/**
 * One armed confirm for a whole Row list: arming a row's action disarms every other row's, so two rows never ask
 * "tap again" at once. A row outside a list keeps its own.
 */
import { createContext, useContext } from 'react'

import { useArmedConfirm, type RowArm } from '../hero/row-arm.js'

export const ListArmContext = createContext<RowArm | null>(null)

/** The key of one row's action in the list's single arm. */
export function armKey(deviceId: number, actionId: string): string {
  return `${deviceId}:${actionId}`
}

/** The action id this row has armed, or `null` (another row's or none). */
export function armedActionOf(arm: RowArm, deviceId: number): string | null {
  const prefix = `${deviceId}:`
  return arm.armedId !== null && arm.armedId.startsWith(prefix) ? arm.armedId.slice(prefix.length) : null
}

/** The list's arm when the row sits in one, else the row's own. */
export function useListArm(): RowArm {
  const own = useArmedConfirm()
  return useContext(ListArmContext) ?? own
}
