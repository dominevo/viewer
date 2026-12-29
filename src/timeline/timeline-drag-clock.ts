/**
 * timeline-drag-clock — the time under the playhead while a hand drags the list (planning#1722).
 *
 * A store of its own and not state of the timeline: the scrub writes it on every frame of a drag, and only what reads
 * it renders. That is the clock's own text, the dot it replaces and the one hour label it would cover.
 */
import { useSyncExternalStore } from 'react'

export interface DragClockReading {
  /** Whole seconds since the epoch: where a release would land. */
  readonly second: number
  /** Scroll offset of the list, which is the content under the playhead. */
  readonly offsetPx: number
}

export interface DragClock {
  /** `null` while nothing is dragged. */
  readonly read: () => DragClockReading | null
  readonly show: (epochMs: number, offsetPx: number) => void
  readonly hide: () => void
  readonly subscribe: (listener: () => void) => () => void
}

export function createDragClock(): DragClock {
  let reading: DragClockReading | null = null
  const listeners = new Set<() => void>()
  const put = (next: DragClockReading | null): void => {
    reading = next
    listeners.forEach((listener) => listener())
  }
  return {
    read: () => reading,
    show: (epochMs, offsetPx) => {
      const second = Math.floor(epochMs / 1_000)
      if (reading !== null && reading.second === second && reading.offsetPx === offsetPx) return
      put({ second, offsetPx })
    },
    hide: () => {
      if (reading !== null) put(null)
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

const NEVER_HEARD = (): (() => void) => () => undefined

/** Renders again only when what `select` answers changes. */
export function useDragClock<T extends number | boolean | null>(
  clock: DragClock | undefined,
  select: (reading: DragClockReading | null) => T,
): T {
  const snapshot = (): T => select(clock?.read() ?? null)
  return useSyncExternalStore(clock?.subscribe ?? NEVER_HEARD, snapshot, snapshot)
}

/** In the hour column, ending where the event cards may start. */
export const DRAG_CLOCK_LEFT_PX = 1
export const DRAG_CLOCK_WIDTH_PX = 49
export const DRAG_CLOCK_HEIGHT_PX = 20

/** Height of an hour label. Its row is laid out from its top edge. */
const HOUR_LABEL_HEIGHT_PX = 12

/** From the playhead to where a label is clear of the clock, one pixel of air included. */
const CLEAR_PX = DRAG_CLOCK_HEIGHT_PX / 2 + 1

/** `labelTopPx`: top of the label's row, measured from the playhead. Rows are 34 px apart or more, so one at most. */
export const isUnderDragClock = (labelTopPx: number): boolean =>
  labelTopPx < CLEAR_PX && labelTopPx + HOUR_LABEL_HEIGHT_PX > -CLEAR_PX

/** The hour cycle is the locale's, as on the hour labels. Costly to build: once for a locale, not for every second. */
export function dragClockFormat(locale: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

/** From the first digit to the last: AM or PM would not fit in the hour column, and the hour label beside it says it. */
const DIGITS = /\p{Nd}.*\p{Nd}/u

export function dragClockLabel(format: Intl.DateTimeFormat, second: number): string {
  const text = format.format(second * 1_000)
  return DIGITS.exec(text)?.[0] ?? text
}
