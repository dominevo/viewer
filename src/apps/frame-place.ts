/**
 * frame-place — one framed app's page across the loads of its frame (planning#1685).
 *
 * A load opens on the remembered page, or on the page a link asked for, which always wins. Until the page reports
 * being there, whatever else it reports is the landing on its way (the hub's sign-in lands on Home) and is not
 * remembered. A page that never arrives is dropped: at once when the app settles somewhere else, and after
 * two openings in a row that showed nothing (`place-memory.ts` counts them, on disk, so a crash counts too).
 * A frame that reports no path (the desktop shell's view) has nothing remembered: where a link opened it is not
 * where the person is afterwards.
 */
import { framePlaceOf, isSamePage } from './place-model.js'
import type { FrameMemory } from './place-memory.js'

/** How long after its first report a page may still be on its way to where it was sent. */
export const ARRIVAL_WAIT_MS = 5_000
/** Leaving sooner than this after a load started says nothing about the page. */
export const TOO_SOON_MS = 10_000

export interface FramePlace {
  /** A load starts, and the one before it is over. The remembered page to open on; `null` for the app's own start (or the link's page, which the caller opens). */
  readonly begin: (link: string | null) => string | null
  /** The frame was given its address: from here the opening counts. */
  readonly started: () => void
  /** The remembered page the frame has not reported yet, or `null`. */
  readonly pending: () => string | null
  /** The frame is being navigated to the page a link asked for: that is where it is going now. */
  readonly sentTo: (link: string) => void
  /** The page said where it is. */
  readonly report: (path: string) => void
  /** The page the frame was opened on is showing, said by a frame that reports no path. */
  readonly landed: () => void
  /** The page did not load. */
  readonly failed: () => void
  /** The frame is going. */
  readonly leave: () => void
}

export function createFramePlace(memory: FrameMemory | null, mount: string, now: () => number = Date.now): FramePlace {
  /** Where this load was sent, until it is there. */
  let target: { readonly path: string; readonly remembered: boolean } | null = null
  let startedAt = 0
  let firstReportAt: number | null = null
  let broken = false

  const keep = (path: string): void => {
    const place = framePlaceOf(path, mount)
    if (place.kind === 'page') memory?.remember(place.path)
    else if (place.kind !== 'refused') memory?.forget()
  }

  /** The load is over before its page arrived: it counts against the page only when it had the time to. */
  const over = (): void => {
    if (target?.remembered === true && !broken && now() - startedAt < TOO_SOON_MS) memory?.opened()
    target = null
  }

  return {
    begin: (link) => {
      over()
      firstReportAt = null
      broken = false
      if (link !== null) {
        target = { path: link, remembered: false }
        return null
      }
      const stored = memory?.recall() ?? null
      if (stored === null) return null
      // The app may be served somewhere else by now: what is stored is judged again.
      const place = framePlaceOf(stored, mount)
      if (place.kind !== 'page') {
        memory?.forget()
        return null
      }
      target = { path: place.path, remembered: true }
      return place.path
    },
    started: () => {
      startedAt = now()
      if (target?.remembered === true) memory?.opening()
    },
    pending: () => (target?.remembered === true ? target.path : null),
    sentTo: (link) => {
      if (target?.remembered === true) memory?.opened()
      target = { path: link, remembered: false }
      firstReportAt = null
    },
    report: (path) => {
      if (target !== null) {
        firstReportAt ??= now()
        const refused = framePlaceOf(path, mount).kind === 'denied'
        const arrived = isSamePage(path, target.path)
        if (!arrived && !refused && now() - firstReportAt < ARRIVAL_WAIT_MS) return
        if (arrived) memory?.opened()
        else memory?.forget()
        target = null
      }
      keep(path)
    },
    landed: () => {
      if (target?.remembered === true) memory?.opened()
      target = null
    },
    failed: () => {
      broken = true
    },
    leave: over,
  }
}
