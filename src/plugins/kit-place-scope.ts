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
  /** Names the app in the log. */
  readonly appId: string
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
  /** The app went down: every place that came from the disk and was not changed since is dropped. */
  readonly failed: () => void
}

interface Slot {
  readonly state: KitPlaceState
  /** It came from the disk and was not changed since: an app that goes down may have been taken down by it, however late it drew it. */
  readonly recalled: boolean
  /** The app was opened on it and has not stood long enough. */
  readonly onTrial: boolean
  /** A link won over what is stored, which is over once this name is shown. */
  readonly outdated: boolean
  /** The disk did not answer in time: it may hold a place nobody was shown, which only the person may replace. */
  readonly unseen: boolean
}

/** Places the app began to show in one moment, watched together. */
interface Trial {
  stop: () => void
}

const EMPTY: Omit<Slot, 'state'> = Object.freeze({ recalled: false, onTrial: false, outdated: false, unseen: false })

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
export function createKitPlaceScope(places: KitPlaces | null, { appId, restore, acted }: KitPlaceOpening): KitPlaceScope {
  const slots = new Map<string, Slot>()
  const watchers = new Map<string, ReadonlySet<() => void>>()
  const trials = new Map<string, Trial>()
  /** The trial that still takes names: those shown in the same moment. */
  let starting: Trial | null = null

  const recall = (name: string): Slot => {
    const value = places?.of(name).recall() ?? null
    return value === null ? { ...EMPTY, state: NOTHING } : { ...EMPTY, state: { ready: true, value }, recalled: true, onTrial: true }
  }
  const first = (name: string): Slot => {
    if (places === null || !restore) return { ...EMPTY, state: NOTHING, outdated: places !== null }
    return places.loaded() ? recall(name) : { ...EMPTY, state: PENDING }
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

  const inTrial = (trial: Trial): readonly string[] => [...trials].filter(([, its]) => its === trial).map(([name]) => name)
  const endTrial = (name: string): void => {
    const trial = trials.get(name)
    trials.delete(name)
    if (trial !== undefined && inTrial(trial).length === 0) trial.stop()
    slots.set(name, { ...slotOf(name), onTrial: false })
  }
  const proved = (name: string): void => {
    if (!slotOf(name).onTrial) return
    endTrial(name)
    places?.of(name).opened()
  }
  /** One watch for the names shown in one moment, so that they are settled, and written, together. */
  const startTrial = (): Trial => {
    const trial: Trial = { stop: () => undefined }
    starting = trial
    void Promise.resolve().then(() => {
      starting = null
      if (inTrial(trial).length > 0) trial.stop = watchOpening(() => inTrial(trial).forEach(proved))
    })
    return trial
  }
  /** An opening that takes the whole app down is seen by the next one: counted from here until it has held. */
  const tryOut = (name: string): void => {
    if (!slotOf(name).onTrial || trials.has(name)) return
    places?.of(name).opening()
    trials.set(name, starting ?? startTrial())
  }
  /** The disk answered, or it is waited for no longer. */
  const settle = (name: string): void => {
    if (slotOf(name).state.ready) return
    change(name, places?.loaded() === true ? recall(name) : { ...EMPTY, state: NOTHING, unseen: true })
    if (watchers.has(name)) tryOut(name)
  }

  return {
    read: (name) => slotOf(name).state,
    set: (name, value) => {
      const slot = slotOf(name)
      if (!slot.state.ready && !acted.current) {
        log.info('plugin', 'a place set before the stored one was read, by nobody: left out', { app: appId, name })
        return
      }
      const next = value ?? null
      // A page the app chose itself is shown, and does not replace what the late disk holds until the person has acted.
      const unseen = slot.unseen && !acted.current
      const unwritten = slot.outdated || (slot.unseen && !unseen && next !== null)
      if (slot.state.ready && !unwritten && sameValue(slot.state.value, next)) return
      const memory = unseen ? undefined : places?.of(name)
      if (next === null) memory?.forget()
      else if (memory?.remember(next) === false) log.warn('plugin', 'a place is not remembered: only short, plain JSON without credentials is', { app: appId, name })
      change(name, { ...slot, state: next === null ? NOTHING : { ready: true, value: next }, recalled: false, outdated: false, unseen })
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
        if (!slot.recalled) continue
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
