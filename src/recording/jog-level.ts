/**
 * jog-level — how far the ↺ / ↻ buttons of the recorded playback bar jump
 * (planning#1295). One of five levels, picked in the speed / quality chip menu
 * and stored per device (`store/jog-level-store.ts`). The ui-library's own
 * `jogTarget` is fixed at 10 s, so the level-aware target is computed here.
 */

export const JOG_LEVELS_MS = [1_000, 5_000, 10_000, 30_000, 60_000] as const

export type JogLevelMs = (typeof JOG_LEVELS_MS)[number]

export const DEFAULT_JOG_LEVEL_MS: JogLevelMs = 10_000

/** A stored or received value read as a level; anything else is the default. */
export function parseJogLevel(raw: unknown): JogLevelMs {
  return JOG_LEVELS_MS.find((level) => level === raw) ?? DEFAULT_JOG_LEVEL_MS
}

/** The target of a jog of `levelMs` from `baseEpoch`; null without a base. */
export function jogTargetBy(baseEpoch: number | null, dir: 1 | -1, levelMs: JogLevelMs): number | null {
  if (baseEpoch == null) return null
  return baseEpoch + dir * levelMs
}

/** The number drawn on the jog icon: "1", "5", "10", "30", "1m". */
export function jogLevelBadge(levelMs: JogLevelMs): string {
  return levelMs >= 60_000 ? `${levelMs / 60_000}m` : String(levelMs / 1_000)
}
