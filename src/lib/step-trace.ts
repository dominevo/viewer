/**
 * step-trace — one correlation id per ±10 s / one-frame press (planning#1295).
 *
 * The operator reports that these buttons often REWIND the recorded picture
 * instead of landing and holding. The cause can sit in any hop — the press, the
 * jog base, the playback machine, the injected command, the embed, the hub, or
 * something that moves the pointer a moment later — so every press is numbered
 * here and every hop that happens inside `STEP_WINDOW_MS` of it logs that
 * number. The embed side is `embed/src/playback/step-watch.ts`; it receives the
 * id with the `stepFrame` command.
 *
 * Bounded: a press logs its own lines, and the commands that follow it inside
 * the window are capped at `STEP_AFTER_MAX_LINES`. Nothing logs while no press
 * is in its window, so playing costs nothing.
 *
 * Read on the hub: the client log (`/addon/stream-broker/clientlog`), scopes
 * `playback:step` (this app) and `embed:step` (the page), joined on `stepId`.
 */
import { describeStepCommand } from '../live/live-control-map.js'
import { log } from './logger.js'

export const STEP_WINDOW_MS = 3000
export const STEP_AFTER_MAX_LINES = 10
export const STEP_SCOPE = 'playback:step'

export type StepKind = 'jog-back' | 'jog-forward' | 'frame-back' | 'frame-forward'

export interface StepPress {
  readonly id: string
  readonly kind: StepKind
  readonly at: number
}

export interface StepActive extends StepPress {
  readonly sinceMs: number
}

export class StepTracer {
  private seq = 0
  private current: (StepPress & { afterLines: number }) | null = null

  constructor(
    private readonly now: () => number,
    private readonly salt: string,
  ) {}

  /** A press: numbers it and opens its window. */
  begin(kind: StepKind): StepPress {
    this.seq += 1
    const press: StepPress = { id: `${this.salt}${this.seq}`, kind, at: this.now() }
    this.current = { ...press, afterLines: 0 }
    return press
  }

  /** The press whose window is still open, with how long ago it was. */
  active(): StepActive | null {
    const cur = this.current
    if (cur === null) return null
    const sinceMs = this.now() - cur.at
    if (sinceMs > STEP_WINDOW_MS) return null
    return { id: cur.id, kind: cur.kind, at: cur.at, sinceMs }
  }

  /**
   * As `active`, but spends one of the press's after-step lines: null once the
   * budget is gone, so a burst of commands cannot flood the pipe.
   */
  takeAfterSlot(): StepActive | null {
    const act = this.active()
    const cur = this.current
    if (act === null || cur === null) return null
    if (cur.afterLines >= STEP_AFTER_MAX_LINES) return null
    cur.afterLines += 1
    return act
  }
}

function randomSalt(): string {
  return `s${Math.floor(Math.random() * 36 ** 3).toString(36).padStart(3, '0')}-`
}

export const stepTracer = new StepTracer(() => Date.now(), randomSalt())

/**
 * The camera of a step line. The hub lifts a TOP-LEVEL `deviceId` of an entry's
 * data into `tags.deviceId` (`entryDeviceId`, client-log-ingest); `tags` alone
 * stayed in meta and the line did not group per camera.
 */
export function stepDeviceFields(deviceId: number | null): { deviceId?: number; tags?: { deviceId: number } } {
  return deviceId === null ? {} : { deviceId, tags: { deviceId } }
}

/** Per-press summary line (info — shipped without debug mode). */
export function stepLog(
  msg: string,
  deviceId: number | null,
  press: StepPress,
  data: Record<string, unknown> = {},
): void {
  log.info(STEP_SCOPE, msg, {
    ...stepDeviceFields(deviceId),
    stepId: press.id,
    kind: press.kind,
    sinceMs: Date.now() - press.at,
    ...data,
  })
}

/**
 * A command the app just sent to the player. Inside a press's window it is the
 * suspected rewind (a seek, a rate change, a reload), so it is logged tagged
 * with that press; outside the window it costs nothing.
 */
export function noteStepCommand(
  deviceId: number | null,
  what: string,
  data: Record<string, unknown> = {},
): void {
  const act = stepTracer.takeAfterSlot()
  if (act === null) return
  log.info(STEP_SCOPE, 'after-step', {
    ...stepDeviceFields(deviceId),
    stepId: act.id,
    kind: act.kind,
    sinceMs: act.sinceMs,
    what,
    ...data,
  })
}

/** The commands that move the pointer, change its rate or rebuild the session. */
const POINTER_COMMANDS: ReadonlySet<string> = new Set([
  'seek',
  'scrubStart',
  'scrubTo',
  'scrubEnd',
  'scrubCommit',
  'playRecorded',
  'playClip',
  'setRate',
  'goLive',
  'setDevice',
])

/**
 * `noteStepCommand` for a command object on its way to the player, whichever
 * transport shaped it. Only the ones that can move the picture are logged —
 * the step's own command has its press line, and a mute toggle is no suspect.
 */
export function noteStepPlayerCommand(deviceId: number | null, command: unknown): void {
  const described = describeStepCommand(command)
  if (!POINTER_COMMANDS.has(described.kind)) return
  noteStepCommand(deviceId, `command:${described.kind}`, described)
}
