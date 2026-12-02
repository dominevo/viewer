/**
 * highlight-feedback — which of vibration / sound a trigger edge should fire
 * (planning#861). Pure: the hook supplies the clock and the cooldown, the
 * caller performs the plan.
 *
 * A trigger fires on its RISING edge (inactive → active), not on every render
 * it stays lit. Each action is then asked of the per-camera cooldown, once,
 * even when several triggers rose together and all want it.
 */
import type { FeedbackCooldown, HighlightAction } from './highlight-actions'

export type TriggerKind = 'motion' | 'audio' | 'detection'

export type ActiveTriggers = Readonly<Record<TriggerKind, boolean>>
export type TriggerActions = Readonly<Record<TriggerKind, readonly HighlightAction[]>>

export interface FeedbackPlan {
  readonly vibrate: boolean
  readonly sound: boolean
}

const KINDS: readonly TriggerKind[] = ['motion', 'audio', 'detection']

export function planFeedback(
  prev: ActiveTriggers,
  next: ActiveTriggers,
  actions: TriggerActions,
  deviceId: number,
  cooldown: FeedbackCooldown,
  now: number,
): FeedbackPlan {
  const risen = KINDS.filter((k) => next[k] && !prev[k])
  const wants = (a: HighlightAction): boolean => risen.some((k) => actions[k].includes(a))
  return {
    vibrate: wants('vibration') && cooldown.tryFire(deviceId, 'vibration', now),
    sound: wants('sound') && cooldown.tryFire(deviceId, 'sound', now),
  }
}
