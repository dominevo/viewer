import { describe, expect, it } from 'vitest'

import { bytesToBase64 } from '../../lib/bytes-to-base64.js'
import { base64ToBytes, cleanJpeg, photoFormatOf } from '../kit-photo-bytes.js'
import { COMMENT, DEVICE, HIDDEN, PHOTO_CLEAN, PHOTO_WITH_EVERYTHING, photoWith, PLACE, segment, text, TRAILER } from './kit-photo-samples.js'

const bytesOf = (text: string): Uint8Array => Uint8Array.from(text, (char) => char.charCodeAt(0))
const said = (bytes: Uint8Array): string => Buffer.from(bytes).toString('latin1')

describe('a photo without what it says about itself', () => {
  it('loses the place, the device, the note, the preview and what follows its end', () => {
    for (const word of [PLACE, DEVICE, COMMENT, TRAILER, 'ICC_PROFILE']) expect(said(PHOTO_WITH_EVERYTHING)).toContain(word)
    const clean = cleanJpeg(PHOTO_WITH_EVERYTHING)
    expect(clean).toEqual({ bytes: PHOTO_CLEAN, width: 640, height: 480 })
    for (const word of [PLACE, DEVICE, COMMENT, TRAILER, 'ICC_PROFILE']) expect(said(clean?.bytes ?? new Uint8Array())).not.toContain(word)
  })

  it('is the same photo when there was nothing to leave out', () => {
    expect(cleanJpeg(PHOTO_CLEAN)?.bytes).toEqual(PHOTO_CLEAN)
  })

  it.each([
    ['of a kind nobody uses (F0)', segment(0xf0, text(HIDDEN))],
    ['of a kind reserved for later (02)', segment(0x02, text(HIDDEN))],
    ['of the colours (EE) that is not theirs', segment(0xee, text(HIDDEN))],
    ['of the colours (EE) of a kind there is not', segment(0xee, [...text('Adobe'), 0, 100, 0, 0, 0, 0, 65])],
  ])('loses the words in a segment %s', (_name, hidden) => {
    expect(cleanJpeg(photoWith(hidden))?.bytes).toEqual(photoWith())
  })

  it('keeps of the segment of the colours (EE) only how they are coded', () => {
    const words = [...text('Adobe'), 0, 100, 72, 73, 74, 75, 1, ...text(HIDDEN)]
    expect(cleanJpeg(photoWith(segment(0xee, words)))?.bytes).toEqual(PHOTO_CLEAN)
  })

  it.each([
    ['a table (DB)', segment(0xdb, [0, ...Array.from({ length: 64 }, () => 1), ...text(HIDDEN)])],
    ['a table (C4)', segment(0xc4, [0, ...Array.from({ length: 16 }, () => 0), ...text(HIDDEN)])],
    ['the restarts (DD)', segment(0xdd, [0, 4, ...text(HIDDEN)])],
  ])('is nothing when there are words after %s, where a decoder reads none', (_name, hidden) => {
    expect(cleanJpeg(photoWith(hidden))).toBeNull()
  })

  it('keeps the tables and the restarts', () => {
    const whole = photoWith(segment(0xc4, [0, 1, ...Array.from({ length: 15 }, () => 0), 7]), segment(0xdd, [0, 4]))
    expect(cleanJpeg(whole)?.bytes).toEqual(whole)
  })

  it('is nothing when it is not a whole JPEG', () => {
    expect(cleanJpeg(new Uint8Array())).toBeNull()
    expect(cleanJpeg(bytesOf('<svg/>'))).toBeNull()
    for (let cut = 0; cut < PHOTO_CLEAN.length; cut += 1) expect(cleanJpeg(PHOTO_CLEAN.subarray(0, cut))).toBeNull()
  })
})

describe('the format of a photo', () => {
  it('is read from its first bytes', () => {
    expect(photoFormatOf(PHOTO_CLEAN)).toBe('image/jpeg')
    expect(photoFormatOf(bytesOf('\x89PNG\r\n\x1a\n'))).toBe('image/png')
    expect(photoFormatOf(bytesOf('RIFF0000WEBPVP8 '))).toBe('image/webp')
    expect(photoFormatOf(bytesOf('GIF89a'))).toBe('image/gif')
    expect(photoFormatOf(bytesOf('0000ftypheic'))).toBe('image/heic')
    expect(photoFormatOf(bytesOf('0000ftypavif'))).toBe('image/avif')
  })

  it('is none for a drawing written as text, a clip, a document or nothing', () => {
    for (const other of ['<svg xmlns="x"/>', '0000ftypisom', '%PDF-1.7', 'RIFF0000WAVE', '']) expect(photoFormatOf(bytesOf(other))).toBeNull()
  })
})

describe('base64', () => {
  it('goes there and back at every length, over the edge of a piece too', () => {
    for (const length of [0, 1, 2, 3, 4, 255, 6143, 6144, 6145, 20_000]) {
      const bytes = Uint8Array.from({ length }, (_, at) => (at * 37) % 256)
      const text = bytesToBase64(bytes)
      expect(text).toBe(Buffer.from(bytes).toString('base64'))
      expect(base64ToBytes(text)).toEqual(bytes)
    }
  })

  it('refuses what is not', () => {
    for (const text of ['A', 'AB', 'A===', 'AB*D', 'ABCé', 'AA-_']) expect(base64ToBytes(text)).toBeNull()
  })
})
