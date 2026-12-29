/** selection-duration — how long a stretch of time is, as a clock or as the words of a button. */

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

/**
 * `m:ss`, growing to `h:mm:ss` past the hour.
 *
 * The live capture's elapsed label too, since the two share a chip: one
 * formatter, so a period and a recording never read as different kinds of
 * thing in the same slot — and so an hour-long capture says `1:00:00` rather
 * than `60:00`.
 */
export function formatSelectionDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const seconds = total % 60
  const minutes = Math.floor(total / 60) % 60
  const hours = Math.floor(total / 3600)
  return hours > 0
    ? `${hours}:${pad2(minutes)}:${pad2(seconds)}`
    : `${minutes}:${pad2(seconds)}`
}

/**
 * `1m20s`, `45s`, `1h02m` — the span a confirm button names ("Save 1m20s").
 *
 * Distinct from {@link formatSelectionDuration} (a clock, `1:20`): a verb on a
 * button reads better with units, and the unit-less clock stays where a
 * ticking elapsed time is drawn.
 */
export function formatSelectionSpan(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const seconds = total % 60
  const minutes = Math.floor(total / 60) % 60
  const hours = Math.floor(total / 3600)
  if (hours > 0) return `${hours}h${pad2(minutes)}m`
  if (minutes > 0) return `${minutes}m${pad2(seconds)}s`
  return `${seconds}s`
}
