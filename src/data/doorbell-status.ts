/**
 * doorbell-status — what a doorbell publishes, narrowed: the `doorbell` cap's
 * `getStatus` slice, the `doorbell.onPressed` event and the compact "last ring"
 * age. Pure, so the viewer and the embed's indicator read the same facts.
 *
 * The cap declares `status: { kind: 'push' }`, so codegen injects `getStatus`
 * returning `{ lastPressedAt, pressCountSinceStart }`; the live event
 * `doorbell.onPressed` (`{ deviceId, timestamp }`) flips "ringing now" for a
 * short window. A camera without the cap answers nothing: "never rang".
 */
/**
 * Live-event bus category carrying doorbell presses.
 *
 * This MUST equal the hub's `EventCategory.DoorbellOnPressed` bus value —
 * `'doorbell.onPressed'`. Unlike `motion` (whose enum value is kebab-case
 * `'motion.on-motion-changed'`), the doorbell enum value is camelCase, and
 * `subscribeEvent` filters on the BUS category verbatim (the SDK forwards the
 * value to `live.onEvent`). Exported so a regression test pins it to the hub's
 * enum value.
 */
export const DOORBELL_CATEGORY = 'doorbell.onPressed'

/** How long after a press the badge shows the "ringing now" highlight before
 *  auto-clearing back to the subtle "last ring …" state. A press is a pulse
 *  (no release), so the window is purely presentational. */
export const RING_WINDOW_MS = 8_000


/** True when `value` is an object we can index without throwing. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** The polled `getStatus` result narrowed to the two fields the UI consumes. */
export interface DoorbellStatusSnapshot {
  readonly lastPressedAt: number | null
  readonly pressCount: number
}

/** Narrow an unknown `doorbell.getStatus` result to `{ lastPressedAt, pressCount }`,
 *  defaulting to "never rang" when the shape is unexpected. Exported pure. */
export function readDoorbellStatus(status: unknown): DoorbellStatusSnapshot {
  if (!isRecord(status)) return { lastPressedAt: null, pressCount: 0 }
  const lastPressedAt = typeof status.lastPressedAt === 'number' ? status.lastPressedAt : null
  const pressCount = typeof status.pressCountSinceStart === 'number' ? status.pressCountSinceStart : 0
  return { lastPressedAt, pressCount }
}

/** The parsed doorbell press event: device id + press timestamp. Exported pure
 *  for unit testing the shape-narrowing. */
export interface ParsedDoorbellEvent {
  readonly deviceId: number
  readonly timestamp: number
}

/** Narrow the raw `doorbell.onPressed` payload to `{ deviceId, timestamp }`,
 *  returning null when it doesn't apply. */
export function parseDoorbellEvent(event: unknown): ParsedDoorbellEvent | null {
  if (!isRecord(event)) return null
  const deviceId = event.deviceId
  const timestamp = event.timestamp
  if (typeof deviceId !== 'number' || typeof timestamp !== 'number') return null
  return { deviceId, timestamp }
}

/**
 * Compact relative age of the last ring, e.g. `now`, `5m`, `2h`, `3d`. Pure —
 * `now` injected for unit testing. Returns null when there was no ring so the
 * caller can hide the badge entirely.
 */
export function formatRingAgo(lastPressedAt: number | null, now: number): string | null {
  if (lastPressedAt === null) return null
  const deltaSec = Math.max(0, Math.floor((now - lastPressedAt) / 1000))
  if (deltaSec < 60) return 'now'
  const deltaMin = Math.floor(deltaSec / 60)
  if (deltaMin < 60) return `${deltaMin}m`
  const deltaHr = Math.floor(deltaMin / 60)
  if (deltaHr < 24) return `${deltaHr}h`
  const deltaDay = Math.floor(deltaHr / 24)
  return `${deltaDay}d`
}
