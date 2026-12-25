/**
 * @vitest-environment jsdom
 *
 * `useKitShareFile`: a download on the web, a cache file plus the share sheet on the phone, and
 * `failed` — never a throw — when either half refuses.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ctl = vi.hoisted(() => ({
  os: 'web' as 'web' | 'ios',
  saved: [] as { uri: string; mime: string; fileName: string }[],
  shared: [] as { uri: string; mime: string; fileName: string }[],
  accept: true,
  written: [] as { uri: string; text: string }[],
  writeFails: false,
  ops: [] as string[],
}))

vi.mock('react-native', () => ({ Platform: { get OS() { return ctl.os } } }))
vi.mock('../../lib/logger.js', () => ({ log: { warn: () => undefined, info: () => undefined, debug: () => undefined, error: () => undefined } }))
vi.mock('../../lib/share-file.js', () => ({
  saveFile: async (r: { uri: string; mime: string; fileName: string }) => (ctl.saved.push(r), ctl.accept),
  shareFile: async (r: { uri: string; mime: string; fileName: string }) => (ctl.shared.push(r), ctl.accept),
}))
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  EncodingType: { UTF8: 'utf8' },
  deleteAsync: async (uri: string) => void ctl.ops.push(`delete ${uri}`),
  makeDirectoryAsync: async (uri: string) => void ctl.ops.push(`mkdir ${uri}`),
  writeAsStringAsync: async (uri: string, text: string) => {
    if (ctl.writeFails) throw new Error('disk full')
    ctl.written.push({ uri, text })
  },
}))

import { safeFileName, shareKitFile } from '../kit-share-file.js'

beforeEach(() => {
  ctl.os = 'web'
  ctl.accept = true
  ctl.writeFails = false
  ctl.saved.length = 0
  ctl.shared.length = 0
  ctl.written.length = 0
  ctl.ops.length = 0
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => undefined }))
})
afterEach(() => vi.unstubAllGlobals())

describe('shareKitFile', () => {
  it('downloads a blob on the web', async () => {
    expect(await shareKitFile({ name: 'rules.json', mimeType: 'application/json', text: '{}' })).toBe('downloaded')
    expect(ctl.saved).toEqual([{ uri: 'blob:test', mime: 'application/json', fileName: 'rules.json' }])
    expect(ctl.shared).toEqual([])
  })

  it('writes a cache file and opens the share sheet on the phone', async () => {
    ctl.os = 'ios'
    expect(await shareKitFile({ name: 'rules.csv', mimeType: 'text/csv', text: 'a,b' })).toBe('shared')
    expect(ctl.written).toEqual([{ uri: 'file:///cache/kit-share/rules.csv', text: 'a,b' }])
    expect(ctl.ops).toEqual(['delete file:///cache/kit-share/', 'mkdir file:///cache/kit-share/'])
    expect(ctl.shared).toEqual([{ uri: 'file:///cache/kit-share/rules.csv', mime: 'text/csv', fileName: 'rules.csv' }])
  })

  it('writes to an address that decodes to the name, not out of the folder', async () => {
    ctl.os = 'ios'
    await shareKitFile({ name: '%2E%2E%2Fa#b.txt', mimeType: 'text/plain', text: 'x' })
    expect(ctl.written.map((w) => w.uri)).toEqual(['file:///cache/kit-share/%252E%252E%252Fa%23b.txt'])
    expect(ctl.shared[0]?.uri).toBe('file:///cache/kit-share/%252E%252E%252Fa%23b.txt')
    expect(ctl.shared[0]?.fileName).toBe('%2E%2E%2Fa#b.txt')
  })

  it('says failed when the share sheet or the download refuses, or the file cannot be written', async () => {
    ctl.accept = false
    expect(await shareKitFile({ name: 'a.txt', mimeType: 'text/plain', text: 'x' })).toBe('failed')
    ctl.os = 'ios'
    expect(await shareKitFile({ name: 'a.txt', mimeType: 'text/plain', text: 'x' })).toBe('failed')
    ctl.accept = true
    ctl.writeFails = true
    expect(await shareKitFile({ name: 'a.txt', mimeType: 'text/plain', text: 'x' })).toBe('failed')
  })

  it('keeps the file name inside the cache folder', () => {
    expect(safeFileName('../../etc/passwd')).not.toMatch(/[\\/]/)
    expect(safeFileName('a/b\\c.txt')).toBe('a_b_c.txt')
    expect(safeFileName('.hidden')).toBe('hidden')
    expect(safeFileName('  ')).toBe('file')
  })

  it('shortens the stem of a long name and keeps its extension', () => {
    expect(safeFileName(`${'x'.repeat(300)}.pdf`)).toBe(`${'x'.repeat(236)}.pdf`)
    expect(safeFileName('x'.repeat(300))).toBe('x'.repeat(240))
    // Not an extension: a sentence with a full stop in it.
    expect(safeFileName(`a.${'y'.repeat(300)}`)).toBe(`a.${'y'.repeat(238)}`)
    expect(safeFileName(`${'x'.repeat(130)}.conf`)).toBe(`${'x'.repeat(130)}.conf`)
  })

  it('counts bytes, not letters, and never cuts a character in two', () => {
    for (const letter of ['é', '写', '😀']) {
      const name = safeFileName(`a${letter.repeat(200)}.pdf`)
      expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(240)
      expect(name).toMatch(new RegExp(`^a(${letter})+\\.pdf$`, 'u'))
    }
  })

  it('half a character in the name does not stop the share', () => {
    expect(safeFileName('a\ud83d.txt')).toBe('a_.txt')
  })
})
