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

/**
 * The press id of the jog whose seek is running RIGHT NOW. The machine's `seek`
 * reaches the sink synchronously, so the id is set around that one call and read
 * by the sink; any other seek reads `undefined` and is not tagged as a jog.
 */
export interface JogSeekScope {
  readonly current: () => string | undefined
  readonly run: (stepId: string, fn: () => void) => void
}

export function createJogSeekScope(): JogSeekScope {
  let active: string | undefined
  return {
    current: () => active,
    run: (stepId, fn) => {
      active = stepId
      try {
        fn()
      } finally {
        active = undefined
      }
    },
  }
}

/** The jog digit's point size: 0.42 x the bar glyph, rounded, never under 8. */
export function jogBadgeFontSize(glyph: number): number {
  return Math.max(8, Math.round(glyph * 0.42))
}

/** The number drawn on the jog icon: "1", "5", "10", "30", "1m". */
export function jogLevelBadge(levelMs: JogLevelMs): string {
  return levelMs >= 60_000 ? `${levelMs / 60_000}m` : String(levelMs / 1_000)
}
