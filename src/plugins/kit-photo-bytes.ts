/**
 * kit-photo-bytes — what a photo is, byte by byte (planning#1665). Pure, and the last word before one is stored or sent.
 *
 * Every photo is drawn anew on this device first (`assets/photos/shrink-page.html`), which already leaves out what the
 * original said about itself. `cleanJpeg` does not rely on that: it writes the file again with only what a decoder
 * needs, so that no engine of a system can add a place, a time, a device or a second picture. What it does not
 * understand is `null`, and is neither stored nor sent.
 */

/** The formats a photo may come in. Anything else is refused before it is opened, a drawing written as text included. */
export type PhotoFormat = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'image/heic' | 'image/avif'

const HEIC_BRANDS: ReadonlySet<string> = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'])
const AVIF_BRANDS: ReadonlySet<string> = new Set(['avif', 'avis'])

const ascii = (bytes: Uint8Array, from: number, to: number): string => String.fromCharCode(...bytes.subarray(from, to))

/** By what the file begins with, never by its name. */
export function photoFormatOf(bytes: Uint8Array): PhotoFormat | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes[0] === 0x89 && ascii(bytes, 1, 4) === 'PNG') return 'image/png'
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'image/webp'
  if (ascii(bytes, 0, 4) === 'GIF8') return 'image/gif'
  if (ascii(bytes, 4, 8) !== 'ftyp') return null
  const brand = ascii(bytes, 8, 12)
  if (AVIF_BRANDS.has(brand)) return 'image/avif'
  return HEIC_BRANDS.has(brand) ? 'image/heic' : null
}

export interface CleanJpeg {
  readonly bytes: Uint8Array
  readonly width: number
  readonly height: number
}

const SOI = 0xd8
const EOI = 0xd9
const SOS = 0xda
const APP0 = 0xe0
/** Says how the colours are coded: without it some files are drawn in the wrong ones. It holds nothing else. */
const APP14 = 0xee

const isRestart = (marker: number): boolean => marker >= 0xd0 && marker <= 0xd7
/** The frame headers, which hold the size. C4, C8 and CC are something else. */
const isFrame = (marker: number): boolean => marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
/** APP1 to APP15 and the comment: the place, the time, the device, previews. */
const isAboutThePhoto = (marker: number): boolean => (marker > APP0 && marker <= 0xef && marker !== APP14) || marker === 0xfe

function joined(parts: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.byteLength
  }
  return all
}

/** Where the coded picture that starts at `from` ends: at the first marker that is not part of it. */
function endOfScan(bytes: Uint8Array, from: number): number {
  for (let at = from; at + 1 < bytes.length; at += 1) {
    const next = bytes[at + 1] ?? 0
    if (bytes[at] === 0xff && next !== 0 && next !== 0xff && !isRestart(next)) return at
  }
  return -1
}

/** The same picture with nothing said about it, and nothing after its end. `null`: not a whole JPEG. */
export function cleanJpeg(bytes: Uint8Array): CleanJpeg | null {
  if (bytes[0] !== 0xff || bytes[1] !== SOI) return null
  const kept: Uint8Array[] = [bytes.subarray(0, 2)]
  let size: { readonly width: number; readonly height: number } | null = null
  let drawn = false
  let at = 2
  while (at + 1 < bytes.length) {
    if (bytes[at] !== 0xff) return null
    const marker = bytes[at + 1] ?? 0
    if (marker === 0xff) {
      at += 1
      continue
    }
    if (marker === EOI) {
      kept.push(bytes.subarray(at, at + 2))
      return size === null || !drawn ? null : { bytes: joined(kept), ...size }
    }
    const length = ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0)
    const end = at + 2 + length
    if (length < 2 || end > bytes.length) return null
    if (isFrame(marker)) {
      if (length < 8) return null
      size = { height: ((bytes[at + 5] ?? 0) << 8) | (bytes[at + 6] ?? 0), width: ((bytes[at + 7] ?? 0) << 8) | (bytes[at + 8] ?? 0) }
      if (size.width === 0 || size.height === 0) return null
    }
    const stop = marker === SOS ? endOfScan(bytes, end) : end
    if (stop < 0) return null
    drawn = drawn || marker === SOS
    // The first header may carry a small preview after its own fourteen bytes: it is written without.
    if (marker === APP0) {
      if (ascii(bytes, at + 4, at + 9) === 'JFIF\0' && length >= 16) kept.push(new Uint8Array([0xff, APP0, 0, 16, ...bytes.subarray(at + 4, at + 16), 0, 0]))
    } else if (!isAboutThePhoto(marker)) kept.push(bytes.subarray(at, stop))
    at = stop
  }
  return null
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const VALUES = new Int16Array(128).fill(-1)
for (let value = 0; value < ALPHABET.length; value += 1) VALUES[ALPHABET.charCodeAt(value)] = value

/** The way back from `lib/bytes-to-base64.ts`. `null`: not base64. */
export function base64ToBytes(text: string): Uint8Array | null {
  const end = text.endsWith('==') ? text.length - 2 : text.endsWith('=') ? text.length - 1 : text.length
  if (text.length % 4 !== 0 || end % 4 === 1) return null
  const bytes = new Uint8Array(Math.floor((end * 3) / 4))
  let word = 0
  let bits = 0
  let to = 0
  for (let at = 0; at < end; at += 1) {
    const value = VALUES[text.charCodeAt(at)] ?? -1
    if (value < 0) return null
    word = ((word << 6) | value) & 0xffffff
    bits += 6
    if (bits >= 8) {
      bits -= 8
      bytes[to] = (word >> bits) & 0xff
      to += 1
    }
  }
  return bytes
}
