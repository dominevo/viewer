/**
 * step-watch — what the player did around ONE ±1 frame press (planning#1295).
 *
 * The operator reports that the one-frame buttons often REWIND the picture
 * instead of holding a frame. The host numbers every press (`stepId`, see the
 * app's `lib/step-trace.ts`) and hands it to the page with the command; this
 * watch follows that id through the page: what went out on the control channel,
 * the first answers (state, send position, presented frame) and ANY other
 * pointer move, reload or resync inside the window that follows — the suspected
 * rewind — each tagged with the id so the cause is readable next to the press.
 *
 * Bounded by construction: a watch speaks only inside `STEP_WATCH_WINDOW_MS`
 * after a press, at most `STEP_WATCH_MAX_LINES` lines, and ends with ONE
 * `settled` summary. While playing (no press) it says nothing.
 *
 * Pure: the clock, the timer and the sink are injected.
 */

export const STEP_WATCH_WINDOW_MS = 3000
export const STEP_WATCH_MAX_LINES = 14
/** Presented-frame lines per window (`step:frame`), on top of the 14 above. */
export const STEP_WATCH_MAX_FRAME_LINES = 120
/**
 * A seek (jog) step says every DISTINCT presented frame as `step:answer:presented`
 * up to this many lines, on top of the shared budget: the phases of a +10 s jump.
 */
export const STEP_WATCH_MAX_PRESENTED_LINES = 40
/** A presented frame this close to a seek's target has landed on it. */
export const STEP_SEEK_LANDED_TOLERANCE_MS = 500
/** A forward step that lands more than this behind where it started, is a rewind. */
export const STEP_REWIND_TOLERANCE_MS = 500

export type StepWatchSink = (msg: string, data: Record<string, unknown>) => void

export interface StepWatchDeps {
  /** The camera every line is tagged with (`tags.deviceId`). */
  readonly deviceId: number
  readonly now: () => number
  readonly setTimer: (fn: () => void, ms: number) => unknown
  readonly clearTimer: (handle: unknown) => void
  readonly emit: StepWatchSink
}

interface ActiveStep {
  readonly id: string
  readonly dir: 1 | -1
  readonly at: number
  readonly baseEpochMs: number | null
  readonly basePresentedMs: number | null
  /** Where a seek (jog) step was told to go; null for a one-frame step. */
  readonly targetEpochMs: number | null
  presentedLines: number
  landedOnTarget: boolean
  lines: number
  frameLines: number
  answers: number
  firstPositionMs: number | null
  lastPositionMs: number | null
  lastPresentedMs: number | null
  others: number
  timer: unknown
}

/** Whether `landed` is the wrong side of `base` for a step in `dir`. */
export function stepWentWrongWay(dir: 1 | -1, base: number | null, landed: number): boolean {
  if (base === null) return false
  const delta = landed - base
  return dir === 1 ? delta < -STEP_REWIND_TOLERANCE_MS : delta > STEP_REWIND_TOLERANCE_MS
}

export class StepWatch {
  private active: ActiveStep | null = null
  private lastPositionMs: number | null = null
  private lastPresentedMs: number | null = null
  private localSeq = 0

  constructor(private readonly deps: StepWatchDeps) {}

  /** The id of the press being watched, or null outside the window. */
  activeId(): string | null {
    return this.live()?.id ?? null
  }

  /** A press arrived. `hostId` is the host's id; absent from an older host. */
  begin(
    hostId: string | undefined,
    dir: 1 | -1,
    context: Record<string, unknown> = {},
    targetEpochMs: number | null = null,
  ): string {
    this.settle('superseded')
    this.localSeq += 1
    const id = hostId ?? `embed-${this.localSeq}`
    const step: ActiveStep = {
      id,
      dir,
      at: this.deps.now(),
      baseEpochMs: this.lastPositionMs,
      basePresentedMs: this.lastPresentedMs,
      targetEpochMs,
      presentedLines: 0,
      landedOnTarget: false,
      lines: 0,
      frameLines: 0,
      answers: 0,
      firstPositionMs: null,
      lastPositionMs: null,
      lastPresentedMs: null,
      others: 0,
      timer: null,
    }
    step.timer = this.deps.setTimer(() => this.settle('window'), STEP_WATCH_WINDOW_MS)
    this.active = step
    this.say(step, 'begin', {
      dir,
      baseEpochMs: step.baseEpochMs,
      basePresentedMs: step.basePresentedMs,
      ...context,
    })
    return id
  }

  /**
   * A ±jog seek arrived under the host's press id. There is no `dir` on a seek:
   * it is read from where the pointer was last known to be.
   */
  beginSeek(hostId: string, epochMs: number, context: Record<string, unknown> = {}): string {
    const from = this.lastPositionMs
    const dir = from === null || epochMs >= from ? 1 : -1
    return this.begin(hostId, dir, { seekEpochMs: epochMs, ...context }, epochMs)
  }

  /** Something went out on the control channel (`t`: the message type). */
  sent(t: string, data: Record<string, unknown> = {}): void {
    const step = this.live()
    if (step === null) return
    this.say(step, 'send', { t, ...data })
  }

  /** The step command could not be handed to the session, or was refused. */
  refused(why: string): void {
    const step = this.live()
    if (step !== null) this.say(step, 'refused', { why })
  }

  /** A state the hub answered with. */
  state(state: string): void {
    const step = this.live()
    if (step === null) return
    step.answers += 1
    this.say(step, 'answer:state', { state })
  }

  /** The hub's send cursor moved. */
  position(epochMs: number): void {
    this.lastPositionMs = epochMs
    const step = this.live()
    if (step === null) return
    step.answers += 1
    step.lastPositionMs = epochMs
    if (step.firstPositionMs === null) step.firstPositionMs = epochMs
    const wrong = stepWentWrongWay(step.dir, step.baseEpochMs, epochMs)
    if (step.firstPositionMs === epochMs || wrong) {
      this.say(step, 'answer:position', {
        epochMs,
        deltaMs: step.baseEpochMs === null ? null : epochMs - step.baseEpochMs,
        wrongWay: wrong,
      })
    }
  }

  /** The frame actually on screen. */
  presented(epochMs: number): void {
    this.lastPresentedMs = epochMs
    const step = this.live()
    if (step === null) return
    const first = step.lastPresentedMs === null
    const previous = step.lastPresentedMs
    this.sayFrame(step, epochMs)
    step.lastPresentedMs = epochMs
    if (step.targetEpochMs !== null) {
      if (epochMs !== previous) this.sayPhase(step, epochMs, step.targetEpochMs)
      return
    }
    const wrong = stepWentWrongWay(step.dir, step.basePresentedMs, epochMs)
    if (first || wrong) {
      this.say(step, 'answer:presented', {
        epochMs,
        deltaMs: step.basePresentedMs === null ? null : epochMs - step.basePresentedMs,
        wrongWay: wrong,
      })
    }
  }

  /** Any other event inside the window: a pointer move, a reload, a resync. */
  note(what: string, data: Record<string, unknown> = {}): void {
    const step = this.live()
    if (step === null) return
    step.others += 1
    this.say(step, 'after-step', { what, ...data })
  }

  /** The camera is gone: forget the press without a summary, and its timer. */
  dispose(): void {
    if (this.active !== null) this.deps.clearTimer(this.active.timer)
    this.active = null
  }

  private live(): ActiveStep | null {
    const step = this.active
    if (step === null) return null
    if (this.deps.now() - step.at > STEP_WATCH_WINDOW_MS) {
      this.settle('window')
      return null
    }
    return step
  }

  private settle(reason: 'window' | 'superseded'): void {
    const step = this.active
    if (step === null) return
    this.active = null
    this.deps.clearTimer(step.timer)
    this.deps.emit('step:settled', {
      tags: { deviceId: this.deps.deviceId },
      stepId: step.id,
      reason,
      dir: step.dir,
      sinceMs: this.deps.now() - step.at,
      answers: step.answers,
      others: step.others,
      baseEpochMs: step.baseEpochMs,
      firstPositionMs: step.firstPositionMs,
      lastPositionMs: step.lastPositionMs,
      lastPresentedMs: step.lastPresentedMs,
      targetEpochMs: step.targetEpochMs,
      landedOnTarget: step.targetEpochMs === null ? null : step.landedOnTarget,
      // No answer at all is the "the hub did not move" case, said out loud.
      silent: step.answers === 0,
      wrongWay:
        stepWentWrongWay(step.dir, step.baseEpochMs, step.lastPositionMs ?? Number.NaN) ||
        stepWentWrongWay(step.dir, step.basePresentedMs, step.lastPresentedMs ?? Number.NaN),
    })
  }

  /**
   * Every frame presented inside the window, with its own cap: the paused
   * prefix of a step is played out frame by frame and this is what shows how
   * (at 1x, or dropped). `step:frame` lines are bounded by `STEP_WATCH_MAX_FRAME_LINES`.
   */
  private sayFrame(step: ActiveStep, epochMs: number): void {
    if (step.frameLines >= STEP_WATCH_MAX_FRAME_LINES) return
    step.frameLines += 1
    this.deps.emit('step:frame', {
      tags: { deviceId: this.deps.deviceId },
      stepId: step.id,
      sinceMs: this.deps.now() - step.at,
      epochMs,
      stepMs: step.lastPresentedMs === null ? null : epochMs - step.lastPresentedMs,
    })
  }

  /**
   * One phase of a seek: a distinct frame presented, with its distance to the
   * target. Own cap; silent once a frame has landed on the target.
   */
  private sayPhase(step: ActiveStep, epochMs: number, target: number): void {
    if (step.landedOnTarget || step.presentedLines >= STEP_WATCH_MAX_PRESENTED_LINES) return
    step.presentedLines += 1
    const targetDeltaMs = epochMs - target
    const onTarget = Math.abs(targetDeltaMs) <= STEP_SEEK_LANDED_TOLERANCE_MS
    if (onTarget) step.landedOnTarget = true
    this.deps.emit('step:answer:presented', {
      tags: { deviceId: this.deps.deviceId },
      stepId: step.id,
      sinceMs: this.deps.now() - step.at,
      epochMs,
      deltaMs: step.basePresentedMs === null ? null : epochMs - step.basePresentedMs,
      targetDeltaMs,
      onTarget,
      wrongWay: stepWentWrongWay(step.dir, step.basePresentedMs, epochMs),
    })
  }

  private say(step: ActiveStep, msg: string, data: Record<string, unknown>): void {
    if (step.lines >= STEP_WATCH_MAX_LINES) return
    step.lines += 1
    this.deps.emit(`step:${msg}`, {
      tags: { deviceId: this.deps.deviceId },
      stepId: step.id, sinceMs: this.deps.now() - step.at, ...data })
  }
}
