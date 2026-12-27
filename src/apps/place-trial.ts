/**
 * place-trial — a remembered place is on trial from the moment it is read until it has held (planning#1685).
 *
 * An app that goes down meanwhile may have been taken down by the place, also from outside the screen that was restored
 * (a node that stays mounted, a callback told about the section) and before any effect could count the opening. The
 * boundary above the app drops the place then, so the next try starts fresh.
 */
import type { PlaceOpening } from './place-memory.js'

interface Recalled extends PlaceOpening {
  readonly recall: () => unknown
  readonly forget: () => void
}

export interface PlaceTrial<T extends Recalled> {
  /** The same memory, watched. */
  readonly memory: T
  /** The app went down: a place still on trial is dropped. */
  readonly failed: () => void
}

export function createPlaceTrial<T extends Recalled>(memory: T): PlaceTrial<T> {
  let onTrial = false
  return {
    memory: {
      ...memory,
      recall: () => {
        const place = memory.recall()
        if (place !== null && place !== undefined) onTrial = true
        return place
      },
      opened: () => {
        onTrial = false
        memory.opened()
      },
    },
    failed: () => {
      if (!onTrial) return
      onTrial = false
      memory.forget()
    },
  }
}
