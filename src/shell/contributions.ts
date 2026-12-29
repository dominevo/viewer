/**
 * The places the Shell keeps for another app to fill (planning#909). The Shell reads a place and never imports who fills
 * it; an app fills its own with one call, when the viewer starts or whenever the app is loaded.
 * One instance: an app in a bundle of its own asks this module from the Shell.
 */
import { useEffect, useSyncExternalStore } from 'react'

import type { GalleryEntry } from '../gallery/gallery-types.js'
import { log } from '../lib/logger.js'

export interface ShellContributions {
  /** The blocks of the design gallery that show the player's controls. */
  readonly playerSamples: readonly GalleryEntry[]
}

type Held = { readonly [Place in keyof ShellContributions]: ShellContributions[Place] | null }

let held: Held = { playerSamples: null }
const listeners = new Set<() => void>()

/** Fill places; a place filled before takes the new value. */
export function contribute(added: Partial<ShellContributions>): void {
  held = { ...held, ...added }
  for (const listener of [...listeners]) listener()
}

/** What a place holds, `null` while nobody filled it. */
export function contributed<Place extends keyof ShellContributions>(place: Place): Held[Place] {
  return held[place]
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** {@link contributed}, kept current. An empty place is logged: its owner draws that it is not available. */
export function useContribution<Place extends keyof ShellContributions>(place: Place): Held[Place] {
  const value = useSyncExternalStore(subscribe, () => contributed(place), () => contributed(place))
  const empty = value === null
  useEffect(() => {
    if (empty) log.warn('shell', 'nobody filled this place of the shell', { place })
  }, [empty, place])
  return value
}
