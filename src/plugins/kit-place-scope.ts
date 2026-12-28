/**
 * kit-place-scope — the places an app keeps under names of its own (`useKitPlace`, planning#1685), for one run of its
 * bundle. What outlives the run is `apps/place-memory.ts`; this holds what each name shows now, for every part of the app
 * that asks for it, and the rules of an opening: a link wins over what is remembered, the disk may not have answered yet,
 * and a place is on trial until the app has stood on it.
 */
import { createContext } from 'react'

import type { KitPlaceMemory } from '../apps/place-memory.js'
import { log } from '../lib/logger.js'
import { watchOpening } from './restore-guard.js'

export interface KitPlaceState {
  /** `false` while the stored places are not read yet. */
  readonly ready: boolean
  readonly value: unknown
}

/** What outlives the run, for one app. */
export interface KitPlaces {
  readonly loaded: () => boolean
  /** Resolves once the places are read, or after a bounded wait. Never rejects. */
  readonly ready: () => Promise<void>
  readonly of: (name: string) => KitPlaceMemory
}

export interface KitPlaceOpening {
  /** `false` when a link opened the app: what it names wins. */
  readonly restore: boolean
  /** True once the person has touched the app in this run. */
  readonly acted: { readonly current: boolean }
}

export interface KitPlaceScope {
  /** The same object until the place changes. */
  readonly read: (name: string) => KitPlaceState
  readonly set: (name: string, value: unknown) => void
  /** A part of the app shows this place. Returns the stop. */
  readonly watch: (name: string, onChange: () => void) => () => void
  /** The app went down: a place still on trial is dropped. */
  readonly failed: () => void
}

interface Slot {
  readonly state: KitPlaceState
  /** It came from the disk and the app has not stood on it long enough. */
  readonly onTrial: boolean
  /** A link won over what is stored, which is over once this name is shown. */
  readonly outdated: boolean
}

const PENDING: KitPlaceState = Object.freeze({ ready: false, value: null })
const NOTHING: KitPlaceState = Object.freeze({ ready: true, value: null })

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  try {
    return typeof a === typeof b && typeof a === 'object' && JSON.stringify(a) === JSON.stringify(b)
  } catch {
    return false
  }
}

/** `places` is `null` when nobody is signed in: a name holds what it is given, for this run only. */
export function createKitPlaceScope(places: KitPlaces | null, { restore, acted }: KitPlaceOpening): KitPlaceScope {
  const slots = new Map<string, Slot>()
  const watchers = new Map<string, ReadonlySet<() => void>>()
  const trials = new Map<string, () => void>()

  const recalled = (name: string): Slot => {
    const value = places?.of(name).recall() ?? null
    return { state: value === null ? NOTHING : { ready: true, value }, onTrial: value !== null, outdated: false }
  }
  const first = (name: string): Slot => {
    if (places === null || !restore) return { state: NOTHING, onTrial: false, outdated: places !== null }
    return places.loaded() ? recalled(name) : { state: PENDING, onTrial: false, outdated: false }
  }
  const slotOf = (name: string): Slot => {
    const known = slots.get(name)
    if (known !== undefined) return known
    const slot = first(name)
    slots.set(name, slot)
    return slot
  }
  const change = (name: string, slot: Slot): void => {
    slots.set(name, slot)
    for (const told of watchers.get(name) ?? []) told()
  }

  const endTrial = (name: string): void => {
    trials.get(name)?.()
    trials.delete(name)
    slots.set(name, { ...slotOf(name), onTrial: false })
  }
  const proved = (name: string): void => {
    if (!slotOf(name).onTrial) return
    endTrial(name)
    places?.of(name).opened()
  }
  /** An opening that takes the whole app down is seen by the next one: counted from here until it has held. */
  const tryOut = (name: string): void => {
    if (!slotOf(name).onTrial || trials.has(name)) return
    places?.of(name).opening()
    trials.set(name, watchOpening(() => proved(name)))
  }
  /** The disk answered, or it is waited for no longer. */
  const settle = (name: string): void => {
    if (slotOf(name).state.ready) return
    change(name, places?.loaded() === true ? recalled(name) : { ...slotOf(name), state: NOTHING })
    if (watchers.has(name)) tryOut(name)
  }

  return {
    read: (name) => slotOf(name).state,
    set: (name, value) => {
      const slot = slotOf(name)
      if (!slot.state.ready && !acted.current) {
        log.debug('plugin', 'a place set before the stored one was read, by nobody: left out', { name })
        return
      }
      const next = value ?? null
      const memory = places?.of(name)
      if (slot.state.ready && !slot.outdated && sameValue(slot.state.value, next)) return
      if (next === null) memory?.forget()
      else if (memory?.remember(next) === false) log.warn('plugin', 'a place is not remembered: only short, plain JSON without credentials is', { name })
      change(name, { ...slot, state: next === null ? NOTHING : { ready: true, value: next }, outdated: false })
    },
    watch: (name, onChange) => {
      watchers.set(name, new Set([...(watchers.get(name) ?? []), onChange]))
      const slot = slotOf(name)
      if (slot.outdated) {
        slots.set(name, { ...slot, outdated: false })
        places?.of(name).forget()
      }
      if (!slot.state.ready) void places?.ready().then(() => settle(name))
      tryOut(name)
      return () => {
        const left = new Set([...(watchers.get(name) ?? [])].filter((told) => told !== onChange))
        if (left.size > 0) {
          watchers.set(name, left)
          return
        }
        watchers.delete(name)
        // The person went elsewhere: an app that crashed is told apart by `failed`, which comes first.
        proved(name)
      }
    },
    failed: () => {
      for (const [name, slot] of slots) {
        if (!slot.onTrial) continue
        endTrial(name)
        places?.of(name).forget()
      }
    },
  }
}

/** The link launch a frame is on: a new number for each link, unmoved by a plain opening or by the frame being hidden. */
export function nextLinkLaunch(previous: number | null, initialPath: string, visible: boolean, launchSeq: number): number | null {
  return visible && initialPath !== '/' ? launchSeq : previous
}

/** `null` outside a plugin frame. */
export const KitPlaceContext = createContext<KitPlaceScope | null>(null)
