/**
 * When a report may go out: the on/off switch, the pause, the hub's spacing and the operator's cadence.
 *
 * Pure: the caller passes the clock. The hub decides too (it answers `too-soon`); this keeps the phone from asking
 * for a verdict it already knows.
 */
import type { PersonalDeviceSettings } from './settings.js'

/** The shortest gap the hub accepts between two reports of one device (its own constant answers `too-soon`). */
export const HUB_MIN_REPORT_SPACING_MS = 10_000
/** Added when waiting the spacing out: the hub counts on its own clock, from when the report reached it. */
const SPACING_MARGIN_MS = 500
export const PAUSE_MS = 60 * 60 * 1000
/** Coming to the foreground reports a fresh position, but not on every focus change. */
export const FOREGROUND_MIN_GAP_MS = 60_000
/** The OS wakes a background task at most about this often: the "when you move" mode still sends a heartbeat. */
export const BACKGROUND_HEARTBEAT_MS = 15 * 60 * 1000

/** What woke the reporter. */
export type ReportTrigger =
  | 'location-update'
  | 'region'
  | 'foreground'
  | 'background-task'
  | 'setup'
  /** The report before left positions on disk: the next batch, or the same one again. */
  | 'rest-of-trail'

export type GateRefusal = 'disabled' | 'no-device' | 'paused' | 'spacing' | 'cadence'
export type GateVerdict = { readonly send: true } | { readonly send: false; readonly reason: GateRefusal }

export function pauseUntil(now: number): number {
  return now + PAUSE_MS
}

export function isPaused(settings: Pick<PersonalDeviceSettings, 'pausedUntil'>, now: number): boolean {
  return settings.pausedUntil !== null && settings.pausedUntil > now
}

/** Ms left of a pause, 0 when not paused. */
export function pauseRemainingMs(settings: Pick<PersonalDeviceSettings, 'pausedUntil'>, now: number): number {
  return settings.pausedUntil !== null && settings.pausedUntil > now ? settings.pausedUntil - now : 0
}

/** The shortest gap the cadence asks for between two accepted reports from this trigger. */
function cadenceGapMs(settings: Pick<PersonalDeviceSettings, 'cadence'>, trigger: ReportTrigger): number {
  // setup is the operator's own tap; a region crossing IS the arrive/leave moment, whatever the cadence
  // and the rest of a trail finishes a report that was already due
  if (trigger === 'setup' || trigger === 'region' || trigger === 'rest-of-trail') return 0
  if (settings.cadence !== 'move') return settings.cadence * 60_000
  if (trigger === 'foreground') return FOREGROUND_MIN_GAP_MS
  // a location update IS the movement the mode waits for; only the heartbeat of the task needs a gap
  return trigger === 'background-task' ? BACKGROUND_HEARTBEAT_MS : 0
}

/** Ms until the hub takes another report, 0 when it does now. A time in the future is a clock set back: ignored. */
function spacingLeftMs(settings: Pick<PersonalDeviceSettings, 'lastAcceptedAt' | 'lastAttemptAt'>, now: number): number {
  const elapsed = [settings.lastAttemptAt, settings.lastAcceptedAt].flatMap((at) => (at !== null && at <= now ? [now - at] : []))
  return elapsed.length === 0 ? 0 : Math.max(0, HUB_MIN_REPORT_SPACING_MS - Math.min(...elapsed))
}

/** How long to wait before the next report may go, 0 when it may go now. */
export function spacingWaitMs(settings: Pick<PersonalDeviceSettings, 'lastAcceptedAt' | 'lastAttemptAt'>, now: number): number {
  const left = spacingLeftMs(settings, now)
  return left === 0 ? 0 : left + SPACING_MARGIN_MS
}

export function reportGate(
  settings: Pick<PersonalDeviceSettings, 'enabled' | 'deviceId' | 'pausedUntil' | 'cadence' | 'lastAcceptedAt' | 'lastAttemptAt'>,
  now: number,
  trigger: ReportTrigger,
): GateVerdict {
  if (!settings.enabled) return { send: false, reason: 'disabled' }
  if (settings.deviceId === null) return { send: false, reason: 'no-device' }
  if (isPaused(settings, now)) return { send: false, reason: 'paused' }
  if (spacingLeftMs(settings, now) > 0) return { send: false, reason: 'spacing' }
  const gap = cadenceGapMs(settings, trigger)
  if (gap > 0 && settings.lastAcceptedAt !== null && now - settings.lastAcceptedAt < gap) {
    return { send: false, reason: 'cadence' }
  }
  return { send: true }
}
