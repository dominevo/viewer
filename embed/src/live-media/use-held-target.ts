/**
 * use-held-target: the quality of a tile whose camera is being talked through stays what it was. Another stream would
 * end the talk under the person's finger (planning#1368). What was asked for meanwhile comes after it.
 */
import { useState } from 'react'
import type { EmbedTarget } from '../embed/set-device-command'

const profileOf = (target: EmbedTarget): string | null => (target.kind === 'profile' ? target.profile : null)

export const isSameTarget = (one: EmbedTarget, other: EmbedTarget): boolean =>
  one.kind === other.kind && profileOf(one) === profileOf(other)

export function useHeldTarget(target: EmbedTarget, isHeld: boolean): EmbedTarget {
  const [shown, setShown] = useState(target)
  if (isHeld || isSameTarget(shown, target)) return shown
  setShown(target)
  return target
}
