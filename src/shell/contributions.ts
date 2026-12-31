/**
 * The places the Shell keeps for another app to fill (planning#909). The Shell reads a place and never imports who fills
 * it; an app fills its own with one call, when the viewer starts or whenever the app is loaded.
 * One instance: an app in a bundle of its own asks this module from the Shell.
 */
import { useEffect, useSyncExternalStore, type ComponentType } from 'react'

import type { GalleryEntry } from '../gallery/gallery-types.js'
import type { LiveViewProps } from '../live/live-view-types.js'
import type { CallHearing } from '../call/use-system-call.js'
import type { LazyBlockControls } from '../lib/lazy-block.js'
import { log } from '../lib/logger.js'

export interface CallScreenProps {
  readonly deviceId: number
  /** The hub's event id of the press; absent when the screen was opened by hand. */
  readonly callId?: string
  /** Ends the call and leaves the page. The Shell owns the call in the system (`call/use-system-call.ts`): the screen never ends it itself. */
  readonly close: (cause: string) => void
  /** Ends the call and goes to the camera's live view, in the place of this page. */
  readonly openCamera: () => void
  /** Who carries the call's sound, and what native says of it. Absent: the screen does. */
  readonly hearing?: CallHearing
}

/** What an app draws in a place. One that loads on first use is made with `lazyBlock`, which can load again after a failure. */
export type ContributedBlock<Props extends object = object> = ComponentType<Props> & Partial<LazyBlockControls>

export interface ShellContributions {
  /** The screen of an answered doorbell call: the picture and the talk (`call/CallPlace.tsx`). */
  readonly callScreen: ContributedBlock<CallScreenProps>
  /** The on-demand player, drawn while one is asked for (`shell/OnDemandPlayerPlace.tsx`). */
  readonly onDemandPlayer: ContributedBlock
  /** The live player of one camera, for the camera picture of an app's tile (`plugins/KitCameraPicture.tsx`). */
  readonly livePlayer: ContributedBlock<LiveViewProps>
  /** The blocks of the design gallery that show the player's controls. */
  readonly playerSamples: readonly GalleryEntry[]
}

type Held = { readonly [Place in keyof ShellContributions]: ShellContributions[Place] | null }

let held: Held = { callScreen: null, onDemandPlayer: null, livePlayer: null, playerSamples: null }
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
