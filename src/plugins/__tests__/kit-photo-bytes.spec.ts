import { describe, expect, it } from 'vitest'

import { bytesToBase64 } from '../../lib/bytes-to-base64.js'
import { base64ToBytes, cleanJpeg, photoFormatOf } from '../kit-photo-bytes.js'
import { COMMENT, DEVICE, PHOTO_CLEAN, PHOTO_WITH_EVERYTHING, PLACE, TRAILER } from './kit-photo-samples.js'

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
