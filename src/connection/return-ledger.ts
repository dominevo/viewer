/**
 * return-ledger — what coming back to the app actually did (planning#1531).
 *
 * "The app is completely reloaded when I come back" has three readings, and the logs could tell
 * none of them apart: a NEW runtime (the OS ended the old one, or an update replaced it), a framed
 * app that ran its bundle again inside a living runtime, or content that emptied and filled. One
 * `app return` line per return says which, with how long the app was away and how many memory
 * warnings the OS raised.
 *
 * It carries app ids and counts only. No name, host, address or user ever goes in a line.
 *
 * A frame reports each time it STARTS a load, with the reason (a `retry` is a person's, a `recovery`
 * is the frame's own after a network failure); the ledger turns "did it load
 * between leaving and settling" into kept / remounted / dropped / opened. The line is written a few seconds
 * after the return rather than at it, because what remounts a frame (a refetched catalogue, a
 * renewed token, another route) lands after the socket is back, not with the `active` status.
 *
 * No react-native import: `src/data/**` and plain node specs can load it.
 */
import type { PreviousExit } from '../lib/crash-record.js'
import { log } from '../lib/logger.js'
import { LIFECYCLE_SCOPE } from './lifecycle-trace.js'

/** How long after the return the line is written: long enough for the reconnect and its refetches. */
export const RETURN_SETTLE_MS = 5_000

/**
 * Why a frame started a load. `source` is a change of WHAT is loaded that is not a version. `retry`
 * is the person's (the Retry button, the strip's reload); `recovery` is the frame's own new attempt
 * after a network failure, when the hub is reached again or differently.
 */
export type FrameLoadReason = 'first' | 'version' | 'source' | 'retry' | 'recovery'

/** Who asked for a load of the same thing again. */
export type FrameReloadCause = 'person' | 'recovery'

/** `opened`: not on screen when the app left, first loaded since. Not a remount. */
export type FrameOutcome = 'kept' | 'remounted' | 'dropped' | 'opened'

export interface FrameLoadIdentity {
  readonly loadKey: string
  readonly version: string
  readonly attempt: number
}

export interface FrameReturn {
  readonly app: string
  readonly outcome: FrameOutcome
  readonly reasons: readonly FrameLoadReason[]
}

export interface ReturnReport {
  readonly runtime: 'kept'
  readonly awayMs: number | null
  readonly frames: readonly FrameReturn[]
  readonly remounted: number
  readonly memoryWarnings: number
  readonly updateReload: false
}

export function frameLoadReason(previous: FrameLoadIdentity | null, next: FrameLoadIdentity, cause: FrameReloadCause = 'person'): FrameLoadReason {
  if (previous === null) return 'first'
  if (previous.version !== next.version) return 'version'
  if (previous.loadKey !== next.loadKey) return 'source'
  return cause === 'recovery' ? 'recovery' : 'retry'
}

export class ReturnLedger {
  /** Frames mounted now. */
  private live = new Set<string>()
  /** Frames mounted when the app left: the ones a return is judged on. */
  private atDeparture: readonly string[] = []
  private loads = new Map<string, readonly FrameLoadReason[]>()
  private warnings = 0

  noteFrameLoad(app: string, reason: FrameLoadReason): void {
    this.live.add(app)
    this.loads.set(app, [...(this.loads.get(app) ?? []), reason])
  }

  noteFrameGone(app: string): void {
    this.live.delete(app)
  }

  noteMemoryWarning(): void {
    this.warnings += 1
  }

  /** The app left the foreground: everything loaded before this is not a remount. */
  noteDeparture(): void {
    this.atDeparture = [...this.live]
    this.loads = new Map()
  }

  /** Close the window a departure opened and describe it. */
  settle(awayMs: number | null): ReturnReport {
    const apps = [...new Set([...this.atDeparture, ...this.loads.keys()])]
    const frames = apps.map((app): FrameReturn => {
      const reasons = this.loads.get(app) ?? []
      if (reasons.length > 0) return { app, outcome: !this.atDeparture.includes(app) && reasons[0] === 'first' ? 'opened' : 'remounted', reasons }
      return { app, outcome: this.live.has(app) ? 'kept' : 'dropped', reasons }
    })
    const report: ReturnReport = {
      runtime: 'kept',
      awayMs,
      frames,
      remounted: frames.filter((frame) => frame.outcome === 'remounted').length,
      memoryWarnings: this.warnings,
      updateReload: false,
    }
    this.warnings = 0
    this.loads = new Map()
    this.atDeparture = [...this.live]
    return report
  }

  reset(): void {
    this.live = new Set()
    this.atDeparture = []
    this.loads = new Map()
    this.warnings = 0
  }
}

/** The one ledger of this runtime. */
export const returnLedger = new ReturnLedger()

/** The return of a runtime that lived through the background. */
export function traceReturn(report: ReturnReport): void {
  log.info(LIFECYCLE_SCOPE, 'app return', { ...report })
}

/**
 * The same line for a runtime that did NOT live through it: written once at launch from the
 * marker the previous runtime left. `memoryWarnings` is null, not zero: the runtime that could
 * have counted them is gone.
 */
export function traceRuntimeStart(previousExit: PreviousExit, markedAt: number | null, now: () => number = () => Date.now()): void {
  log.info(LIFECYCLE_SCOPE, 'app return', {
    runtime: 'new',
    awayMs: markedAt === null ? null : Math.max(0, now() - markedAt),
    previousExit,
    updateReload: previousExit === 'ota-reload',
    frames: [],
    remounted: 0,
    memoryWarnings: null,
  })
}
