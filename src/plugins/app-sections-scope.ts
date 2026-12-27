/**
 * app-sections-scope — which section `AppSections` opens on (planning#1685).
 *
 * The section a person left is the APP's, on this device (`apps/place-memory.ts`). It is not kept per `stateKey`: an app
 * makes new keys as it runs (to move its bar somewhere) and starts them over at every run, so a key says nothing after
 * a restart. Within one run it does: the first bar the app mounts opens where the person was, a key it has not used yet
 * is a request for its `initial`, and a key it used shows what was last shown under it.
 */
import { createContext } from 'react'

import type { SectionMemory } from '../apps/place-memory.js'

export interface SectionScope {
  /** The section to open on under `stateKey`; `undefined` = the app's `initial`. Reads only: a render may be thrown away. */
  readonly recall: (stateKey: string) => string | undefined
  /** This section is on screen under `stateKey`. */
  readonly shown: (stateKey: string, section: string) => void
  /** Whether opening on `initial` is an answer to a link or to the app, and so where the person is now. */
  readonly isRequest: (stateKey: string) => boolean
  /** What outlives the process; `null` when nobody is signed in. */
  readonly memory: SectionMemory | null
}

/** One per run of the app's bundle and per launch. `restore` is false when a link opened the app: what it names wins. */
export function createSectionScope(memory: SectionMemory | null, restore: boolean): SectionScope {
  const byKey = new Map<string, string>()
  return {
    recall: (stateKey) => byKey.get(stateKey) ?? (byKey.size === 0 && restore ? (memory?.recall() ?? undefined) : undefined),
    shown: (stateKey, section) => void byKey.set(stateKey, section),
    isRequest: (stateKey) => !byKey.has(stateKey) && (byKey.size > 0 || !restore),
    memory,
  }
}

/** `null` outside a plugin frame: nothing is remembered. */
export const SectionScopeContext = createContext<SectionScope | null>(null)
