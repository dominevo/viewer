import { describe, expect, it } from 'vitest'

import { isInboxId, parseShareManifest } from '../share-manifest.js'

const manifest = (files: unknown): string => JSON.stringify({ files })

describe('parseShareManifest', () => {
  it('reads name, size and mime type of every file', () => {
    const entries = parseShareManifest(manifest([{ file: '0.jpg', name: 'IMG_1.jpg', size: 12, mimeType: 'image/jpeg' }, { file: '1', name: 'notes', size: 0, mimeType: null }]))
    expect(entries).toEqual([
      { file: '0.jpg', name: 'IMG_1.jpg', size: 12, mimeType: 'image/jpeg' },
      { file: '1', name: 'notes', size: 0, mimeType: null },
    ])
  })

  it('falls back: no name becomes the stored name, a bad size or mime type becomes null', () => {
    expect(parseShareManifest(manifest([{ file: '0.mov', size: -4, mimeType: '' }]))).toEqual([{ file: '0.mov', name: '0.mov', size: null, mimeType: null }])
    expect(parseShareManifest(manifest([{ file: '0', name: 'a', size: 'big' }]))).toEqual([{ file: '0', name: 'a', size: null, mimeType: null }])
  })

  it('drops an entry whose file name could leave the inbox, and the manifest itself', () => {
    const entries = parseShareManifest(manifest([{ file: '../etc/passwd', name: 'x' }, { file: 'a/b', name: 'x' }, { file: '..', name: 'x' }, { file: 'manifest.json', name: 'x' }, { file: '0.txt', name: 'ok' }]))
    expect(entries?.map((entry) => entry.file)).toEqual(['0.txt'])
  })

  it('is null for text that is not a manifest, or one with nothing usable (the inbox is gone)', () => {
    for (const text of ['', 'not json', '[]', '{}', manifest([]), manifest([{ name: 'no file' }]), manifest('x')]) expect(parseShareManifest(text)).toBeNull()
  })
})

describe('isInboxId', () => {
  it('accepts a uuid and refuses anything that is a path', () => {
    expect(isInboxId('3f2b8c1e-5d4a-4e7b-9a10-1c2d3e4f5a6b')).toBe(true)
    for (const bad of ['../x', 'a/b', '', 'short', 'a'.repeat(65), null, undefined, 7]) expect(isInboxId(bad)).toBe(false)
  })
})
