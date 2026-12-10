/**
 * log-ship-policy — what the shipper does with each answer of the hub's
 * client-log ingest (`POST /addon/stream-broker/clientlog/`).
 *
 * Pure, so every status is a table row in a spec. Until planning#1110 the
 * shipper looked at nothing but "did `fetch` throw": a 429 or a 413 resolved
 * like a success and the batch was gone, with no line saying so.
 *
 * | Answer | Meaning | Here |
 * | --- | --- | --- |
 * | 2xx | ingested | done |
 * | 400 | the batch itself is malformed | drop and count — resending cannot help |
 * | 413 | body or entry count over the hub's cap | send a smaller batch; a single entry that still does not fit is dropped and counted |
 * | no answer right after a 413 | the hub closes the request it refused, so the next attempt can die on that socket | the same as the 413 — once |
 * | 429 | rate limited | keep the batch, wait at least `retry-after` |
 * | anything else | the hub could not take it now | keep the batch, back off |
 */

/**
 * The hub refuses a request body over this many bytes. It can do so from the
 * `content-length` alone and then closes the connection, so a client still
 * uploading may see a dropped socket and never the 413 — which is why a body
 * known to be over the cap is not sent at all.
 */
export const SHIP_BODY_MAX_BYTES = 512 * 1024

export type ShipVerdict =
  | { readonly kind: 'ok' }
  | { readonly kind: 'drop' }
  | { readonly kind: 'split' }
  | {
      readonly kind: 'retry'
      /** What the hub asked for, in ms; null when it named nothing usable. */
      readonly retryAfterMs: number | null
      /** The hub itself said "not now" (429): not even a fatal flush goes through. */
      readonly rateLimited: boolean
    }

/** First wait after a refused batch (two ship intervals); doubles per consecutive refusal. */
export const SHIP_BACKOFF_BASE_MS = 8_000
/** The longest wait this client picks on its own. */
export const SHIP_BACKOFF_CAP_MS = 5 * 60_000
/** The longest wait it accepts from a `retry-after`, so a broken header cannot silence it for a day. */
export const SHIP_RETRY_AFTER_CAP_MS = 60 * 60_000

/** `retry-after` in seconds → ms. The HTTP-date form is not used by the hub and reads as "nothing named". */
export function parseRetryAfterMs(header: string | null | undefined): number | null {
  if (header === null || header === undefined) return null
  const trimmed = header.trim()
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null
  const seconds = Number(trimmed)
  return Number.isFinite(seconds) ? Math.round(seconds * 1000) : null
}

export function classifyShipStatus(status: number, retryAfter: string | null | undefined): ShipVerdict {
  if (status >= 200 && status < 300) return { kind: 'ok' }
  if (status === 400) return { kind: 'drop' }
  if (status === 413) return { kind: 'split' }
  if (status === 429) return { kind: 'retry', retryAfterMs: parseRetryAfterMs(retryAfter), rateLimited: true }
  return { kind: 'retry', retryAfterMs: null, rateLimited: false }
}

/**
 * How long to stay silent after the `streak`-th consecutive refusal (1-based).
 * Exponential under a cap, and never shorter than what the hub asked for.
 */
export function shipBackoffMs(streak: number, retryAfterMs: number | null): number {
  const exponent = Math.min(Math.max(streak, 1) - 1, 20)
  const own = Math.min(SHIP_BACKOFF_BASE_MS * 2 ** exponent, SHIP_BACKOFF_CAP_MS)
  if (retryAfterMs === null) return own
  return Math.min(Math.max(own, retryAfterMs), SHIP_RETRY_AFTER_CAP_MS)
}

export interface ShipBatch<T> {
  readonly entries: readonly T[]
  /** Each entry already serialised, in order — the body is built from these, not re-serialised. */
  readonly parts: readonly string[]
}

/**
 * The head of the queue that fits one request: at most `maxEntries`, and at
 * most `maxChars` of serialised entries. Always at least one entry, so an
 * oversized line reaches the hub's verdict (and the drop counter) instead of
 * blocking the queue behind it forever.
 */
export function takeShipBatch<T>(queue: readonly T[], maxEntries: number, maxChars: number): ShipBatch<T> {
  const entries: T[] = []
  const parts: string[] = []
  let chars = 0
  for (const entry of queue) {
    if (entries.length >= maxEntries) break
    const part = JSON.stringify(entry)
    if (entries.length > 0 && chars + part.length > maxChars) break
    entries.push(entry)
    parts.push(part)
    chars += part.length
  }
  return { entries, parts }
}

/** UTF-8 size of a string, without allocating its bytes. */
export function utf8Length(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      bytes += 4
      i += 1
    } else bytes += 3
  }
  return bytes
}
