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

/** Border priority when several triggers are lit: detection > audio > motion. */
const BORDER_ORDER: readonly TriggerKind[] = ['detection', 'audio', 'motion']

/** The trigger that paints the border: the first lit one, in priority order,
 *  whose actions include the border. A trigger that reacts with a vibration or a
 *  sound only never lights it, and never hides a lower one that does. */
export function pickBorderTrigger(active: ActiveTriggers, actions: TriggerActions): TriggerKind | null {
  return BORDER_ORDER.find((k) => active[k] && actions[k].includes('border')) ?? null
}

export interface FeedbackTracker {
  /** Feed the triggers lit NOW; returns what to fire. The first observation for
   *  a camera (a tile mounting, or an in-place camera swap) only seeds the
   *  baseline: a trigger already lit then is a state, not an edge. */
  readonly observe: (deviceId: number, next: ActiveTriggers, actions: TriggerActions, now: number) => FeedbackPlan
}

export function createFeedbackTracker(cooldown: FeedbackCooldown): FeedbackTracker {
  let seenDevice: number | null = null
  let prev: ActiveTriggers | null = null
  return {
    observe(deviceId, next, actions, now) {
      const before = seenDevice === deviceId ? prev : null
      seenDevice = deviceId
      prev = next
      if (before === null) return { vibrate: false, sound: false }
      return planFeedback(before, next, actions, deviceId, cooldown, now)
    },
  }
}
