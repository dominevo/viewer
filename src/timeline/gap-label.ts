/** What a collapsed gap of the timeline says: the ellipsis and how long it lasted. */

/** The glyph the collapsed-gap row leads with. */
export const GAP_ELLIPSIS = '⋯'

export interface DurationParts {
  readonly days: number
  readonly hours: number
  readonly minutes: number
  readonly seconds: number
}

/** Whole-unit decomposition of a duration. Negative input reads as zero. */
export function decomposeDuration(ms: number): DurationParts {
  const total = Math.max(0, Math.floor(ms / 1000))
  return {
    days: Math.floor(total / 86_400),
    hours: Math.floor((total % 86_400) / 3_600),
    minutes: Math.floor((total % 3_600) / 60),
    seconds: total % 60,
  }
}

/** Unit suffixes, so the label is translatable without this module knowing i18n. */
export interface DurationUnitLabels {
  readonly d: string
  readonly h: string
  readonly m: string
  readonly s: string
}

export const DEFAULT_DURATION_UNITS: DurationUnitLabels = { d: 'd', h: 'h', m: 'm', s: 's' }

/**
 * Compact duration for a gap marker: the two most significant non-zero units.
 *
 * "2h 14m", "3d 5h", "45m 12s", "8s". Two units, never three — the marker is a
 * fixed-height row and a third unit is precision nobody reads at a glance.
 * A sub-second hole (which the ribbon does not mark anyway) reads "0s" rather
 * than an empty string, so a label can never render blank.
 */
export function formatGapLabel(ms: number, units: DurationUnitLabels = DEFAULT_DURATION_UNITS): string {
  const { days, hours, minutes, seconds } = decomposeDuration(ms)
  const parts: string[] = []
  if (days > 0) parts.push(`${days}${units.d}`)
  if (hours > 0) parts.push(`${hours}${units.h}`)
  if (minutes > 0) parts.push(`${minutes}${units.m}`)
  if (seconds > 0) parts.push(`${seconds}${units.s}`)
  if (parts.length === 0) return `0${units.s}`
  return parts.slice(0, 2).join(' ')
}
