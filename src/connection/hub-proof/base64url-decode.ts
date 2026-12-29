/** The bytes of a base64url text without padding, or `null`. Each run of bytes has one spelling only. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const VALUES: ReadonlyMap<string, number> = new Map([...ALPHABET].map((char, value) => [char, value]))

export function base64UrlToBytes(text: string): Uint8Array | null {
  if (text.length % 4 === 1) return null
  const bytes = new Uint8Array(Math.floor((text.length * 6) / 8))
  let pending = 0
  let bits = 0
  let length = 0
  for (const char of text) {
    const value = VALUES.get(char)
    if (value === undefined) return null
    pending = (pending << 6) | value
    bits += 6
    if (bits < 8) continue
    bits -= 8
    bytes[length] = pending >> bits
    length += 1
    pending &= (1 << bits) - 1
  }
  return pending === 0 ? bytes : null
}
