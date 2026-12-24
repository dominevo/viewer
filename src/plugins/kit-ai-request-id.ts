/**
 * kit-ai-request-id — the id of one run on the hub (planning#1520). The hub takes a UUID and nothing else.
 *
 * `crypto.randomUUID` is not there on every runtime: a browser only has it on a secure origin, and a viewer opened
 * over plain http on a LAN address is not one. Every run would end `error` there while the hub says it is
 * available. So the id is made from random bytes when no ready UUID can be had: `getRandomValues` exists on an
 * insecure origin too. The id names a run for `cancel`; it is not a secret, so the last resort (`Math.random`)
 * is good enough to tell two runs of one person apart.
 */
export interface AiRequestIdSources {
  /** Ready UUIDs, tried in order. One that throws or answers something else is skipped. */
  readonly uuids: readonly (() => unknown)[]
  /** Fills the bytes with random values, tried in order. One that throws is skipped. */
  readonly fills: readonly ((bytes: Uint8Array<ArrayBuffer>) => unknown)[]
  /** `Math.random`. */
  readonly random: () => number
}

/** A UUID as the hub's input reads one (RFC 4122 layout, any version). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export const isAiRequestId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value)

function randomBytes(sources: AiRequestIdSources): Uint8Array<ArrayBuffer> {
  for (const fill of sources.fills) {
    const bytes = new Uint8Array(16)
    try {
      fill(bytes)
      // A source that left every byte at zero did not fill anything.
      if (bytes.some((byte) => byte !== 0)) return bytes
    } catch {
      // The next source is tried.
    }
  }
  return Uint8Array.from({ length: 16 }, () => Math.floor(sources.random() * 256) & 0xff)
}

/** A version 4 UUID of these 16 bytes. */
export function uuidOfBytes(bytes: Uint8Array): string {
  const hex = Array.from({ length: 16 }, (_, index) => {
    const byte = bytes[index] ?? 0
    // The version and the variant are fixed bits of the layout.
    const fixed = index === 6 ? (byte & 0x0f) | 0x40 : index === 8 ? (byte & 0x3f) | 0x80 : byte
    return fixed.toString(16).padStart(2, '0')
  })
  return [hex.slice(0, 4), hex.slice(4, 6), hex.slice(6, 8), hex.slice(8, 10), hex.slice(10, 16)].map((part) => part.join('')).join('-')
}

/** Never throws. */
export function aiRequestId(sources: AiRequestIdSources): string {
  for (const uuid of sources.uuids) {
    try {
      const made = uuid()
      if (isAiRequestId(made)) return made
    } catch {
      // The next source is tried.
    }
  }
  return uuidOfBytes(randomBytes(sources))
}
