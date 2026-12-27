/**
 * app-builds-store — what the phone holds of each hub app, for the screens that say it (Activity, Versions).
 *
 * Written by the background check (`app-build-updater.ts`) and by the Versions screen when it opens; the copies
 * themselves and which one opens are `held-builds.ts`. In memory only. Keyed by the bundle's family.
 */
import type { AppLabel } from '@dominevo/types'
import { create } from 'zustand'

import type { HeldBuild } from './held-builds.js'

/** `idle`: nothing to say beyond the versions. `failed`: the last try to fetch the listed build did not work. */
export type AppBuildPhase = 'idle' | 'downloading' | 'failed'

export interface AppBuildStatus extends HeldBuild {
  readonly label: AppLabel
  readonly phase: AppBuildPhase
}

export interface AppBuildsState {
  readonly byFamily: Readonly<Record<string, AppBuildStatus>>
  readonly report: (family: string, status: AppBuildStatus) => void
  /** Drops what is not one of these families: the hub withdrew the app, or it is another hub's. */
  readonly retain: (families: readonly string[]) => void
  readonly reset: () => void
}

export const useAppBuildsStore = create<AppBuildsState>((set) => ({
  byFamily: {},
  report: (family, status) =>
    set((s) => {
      const held = s.byFamily[family]
      const same = held !== undefined && held.running === status.running && held.next === status.next && held.runningVersion === status.runningVersion && held.nextVersion === status.nextVersion && held.phase === status.phase && held.broken === status.broken && held.runningBeta === status.runningBeta && held.nextBeta === status.nextBeta && held.label.key === status.label.key && held.label.fallback === status.label.fallback
      return same ? s : { byFamily: { ...s.byFamily, [family]: status } }
    }),
  retain: (families) =>
    set((s) => {
      const kept = Object.entries(s.byFamily).filter(([family]) => families.includes(family))
      return kept.length === Object.keys(s.byFamily).length ? s : { byFamily: Object.fromEntries(kept) }
    }),
  reset: () => set({ byFamily: {} }),
}))

export interface ReadyAppUpdate {
  readonly label: AppLabel
  /** The version of the copy that opens at the next start, when it is known. */
  readonly version: string | null
  /** It is a beta. */
  readonly beta?: true
}

/** The apps with a newer copy waiting for a restart, in a stable order. */
export function readyAppUpdates(byFamily: AppBuildsState['byFamily']): readonly ReadyAppUpdate[] {
  return Object.values(byFamily)
    .flatMap(({ label, next, nextVersion, nextBeta }) => (next === null ? [] : [{ label, version: nextVersion, ...(nextBeta === true ? { beta: true as const } : {}) }]))
    .sort((a, b) => a.label.fallback.localeCompare(b.label.fallback))
}
