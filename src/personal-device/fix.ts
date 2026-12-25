/**
 * One position: what the OS hands over, and the shape the hub takes.
 *
 * Never a made-up position: a non-finite or out-of-range one, a mocked one, or the (0,0) a failed read is padded with
 * is refused here, so nothing the hub's schema would refuse is ever queued.
 */
import type { CapInput } from '../data/cap-types.js'

type ReportInput = CapInput<'personalDeviceApp', 'report'>
/** A position as the hub takes it, at its own `fixAt`. */
export type PersonalFix = NonNullable<ReportInput['locations']>[number]

/**
 * How old a fix may be and still say where the phone is NOW: an older one makes the reporter read the position again,
 * and a sensor read older than this is not used. It never keeps a queued fix from the hub: each has its own time.
 */
export const MAX_FIX_AGE_MS = 10 * 60 * 1000
/** A fix stamped in the future by more than this is a broken clock, not a position. */
const MAX_FIX_FUTURE_MS = 60 * 1000

export interface RawFix {
  readonly latitude: number
  readonly longitude: number
  readonly accuracy?: number | null
  readonly heading?: number | null
  readonly speed?: number | null
  /** Ms epoch the OS took the fix. */
  readonly timestamp: number
  /** The OS says a mock provider made this fix (Android developer option): never a position. */
  readonly mocked?: boolean
}

export function finite(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** The fix as the hub takes it, or null when it is not a position. Its age is not judged. */
export function toPersonalFix(fix: RawFix, now: number): PersonalFix | null {
  const { latitude, longitude, timestamp } = fix
  const valid =
    finite(latitude) &&
    finite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    // exactly (0,0) is what a failed read is padded with, not a place the operator is
    !(latitude === 0 && longitude === 0) &&
    finite(timestamp) &&
    timestamp - now <= MAX_FIX_FUTURE_MS &&
    fix.mocked !== true
  if (!valid) return null
  return {
    latitude,
    longitude,
    fixAt: timestamp,
    ...(finite(fix.accuracy) && fix.accuracy >= 0 ? { accuracy: fix.accuracy } : {}),
    // iOS answers a negative heading / speed when it has none
    ...(finite(fix.heading) && fix.heading >= 0 && fix.heading <= 360 ? { heading: fix.heading } : {}),
    ...(finite(fix.speed) && fix.speed >= 0 ? { speed: fix.speed } : {}),
  }
}

/** Names a position within the trail: the same place at the same moment is the same position. */
export function fixKey(fix: PersonalFix): string {
  return `${fix.fixAt}/${fix.latitude}/${fix.longitude}`
}

/** Young enough to be where the phone is now. */
export function isCurrent(fix: PersonalFix, now: number): boolean {
  return now - fix.fixAt <= MAX_FIX_AGE_MS
}
