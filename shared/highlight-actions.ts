/**
 * highlight-actions — what a highlight trigger DOES when it fires (planning#861),
 * shared by the viewer app (settings editor) and the embed player (the place a
 * trigger actually fires) so both read the stored value the same way.
 *
 * A trigger (motion / audio / detection) used to light the tile border and
 * nothing else. Each now carries a set of actions: the border, a vibration,
 * a sound. Pure module — no React, no platform.
 *
 * ## Stored shape and migration
 *
 * `motionActions` / `audioActions` / `detectionActions` are lists. A document
 * written before the actions existed has none of them: {@link normalizeActions}
 * reads that as `['border']`, which is exactly what the trigger did, so nothing
 * needs a migration pass and an old trigger behaves as it always did.
 *
 * ## At least one stays on
 *
 * A trigger with no action would be a switch that does nothing, so the editor
 * cannot untick the last chip ({@link toggleAction}) and a stored empty list is
 * read as the border.
 *
 * ## The cooldown
 *
 * Vibration and sound are interruptions, not a state: a busy camera would buzz
 * the phone all night. {@link createFeedbackCooldown} lets each camera fire each
 * of them once per {@link HIGHLIGHT_FEEDBACK_COOLDOWN_MS}; another camera has
 * its own window. The border keeps its hold behaviour and is not gated here.
 */

export const HIGHLIGHT_ACTIONS = ['border', 'vibration', 'sound'] as const
export type HighlightAction = (typeof HIGHLIGHT_ACTIONS)[number]

/** What a trigger does when none is stored — the behaviour before actions existed. */
export const DEFAULT_HIGHLIGHT_ACTIONS: readonly HighlightAction[] = ['border']

/** The actions that interrupt (and are therefore rate-limited per camera). */
export type FeedbackAction = Exclude<HighlightAction, 'border'>

export const HIGHLIGHT_VIBRATION_INTENSITIES = ['light', 'medium', 'heavy'] as const
export type HighlightVibrationIntensity = (typeof HIGHLIGHT_VIBRATION_INTENSITIES)[number]

export const HIGHLIGHT_SOUND_TONES = ['beep', 'chime', 'alert'] as const
export type HighlightSoundTone = (typeof HIGHLIGHT_SOUND_TONES)[number]

export const HIGHLIGHT_SOUND_VOLUMES = ['low', 'mid', 'high'] as const
export type HighlightSoundVolume = (typeof HIGHLIGHT_SOUND_VOLUMES)[number]

/** Per camera, per action: how long a vibration / sound stays quiet after firing. */
export const HIGHLIGHT_FEEDBACK_COOLDOWN_MS = 30_000

function isHighlightAction(v: unknown): v is HighlightAction {
  return HIGHLIGHT_ACTIONS.some((a) => a === v)
}

/** A stored action list read safely: unknown entries dropped, duplicates
 *  collapsed, canonical order, and never empty (empty / absent = border). */
export function normalizeActions(stored: unknown): readonly HighlightAction[] {
  if (!Array.isArray(stored)) return DEFAULT_HIGHLIGHT_ACTIONS
  const picked = HIGHLIGHT_ACTIONS.filter((a) => stored.some((s) => isHighlightAction(s) && s === a))
  return picked.length === 0 ? DEFAULT_HIGHLIGHT_ACTIONS : picked
}

/** Tick or untick one action. Unticking the last one is refused: the same list
 *  comes back. */
export function toggleAction(
  current: readonly HighlightAction[],
  action: HighlightAction,
): readonly HighlightAction[] {
  const base = normalizeActions(current)
  if (!base.includes(action)) return normalizeActions([...base, action])
  if (base.length === 1) return base
  return base.filter((a) => a !== action)
}

export interface FeedbackCooldown {
  /** True (and starts the window) when `action` may fire for `deviceId` at
   *  `now`; false while that camera's window for that action is still open. */
  readonly tryFire: (deviceId: number, action: FeedbackAction, now: number) => boolean
}

export function createFeedbackCooldown(
  cooldownMs: number = HIGHLIGHT_FEEDBACK_COOLDOWN_MS,
): FeedbackCooldown {
  const lastFired = new Map<string, number>()
  return {
    tryFire(deviceId, action, now) {
      const key = `${deviceId}:${action}`
      const last = lastFired.get(key)
      if (last !== undefined && now - last < cooldownMs) return false
      lastFired.set(key, now)
      return true
    },
  }
}
