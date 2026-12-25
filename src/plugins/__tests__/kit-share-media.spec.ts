/**
 * @vitest-environment jsdom
 *
 * `useKitShareMedia`: the file name and mime an image URL is handed over with, the hub credential on the
 * download, the share sheet on the result, and `failed` — never a throw — when any step refuses.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ctl = vi.hoisted(() => ({
  os: 'ios' as 'web' | 'ios',
  shared: [] as { uri: string; mime: string; fileName: string }[],
  downloads: [] as { url: string; target: string; headers: Record<string, string> }[],
  status: 200,
  accept: true,
}))

vi.mock('react-native', () => ({ Platform: { get OS() { return ctl.os } } }))
vi.mock('../../lib/logger.js', () => ({ log: { warn: () => undefined, info: () => undefined, debug: () => undefined, error: () => undefined } }))
vi.mock('../../lib/share-file.js', () => ({
  shareFile: async (r: { uri: string; mime: string; fileName: string }) => (ctl.shared.push(r), ctl.accept),
  saveFile: async () => true,
}))
vi.mock('../kit-hub-url.js', () => ({ useHubUrl: () => (p: string) => p, useAuthHeaders: () => () => undefined }))
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  FileSystemSessionType: { FOREGROUND: 1 },
  deleteAsync: async () => undefined,
  makeDirectoryAsync: async () => undefined,
  downloadAsync: async (url: string, target: string, opts: { headers: Record<string, string> }) => {
    ctl.downloads.push({ url, target, headers: opts.headers })
    return { uri: target, status: ctl.status }
  },
}))

import { mediaFileName, mediaMimeType } from '../kit-share-media-model.js'
import { shareKitMedia } from '../kit-share-media.js'

beforeEach(() => {
  ctl.os = 'ios'
  ctl.shared = []
  ctl.downloads = []
  ctl.status = 200
  ctl.accept = true
})
afterEach(() => vi.restoreAllMocks())

describe('media name and mime', () => {
  it('takes the URL file name without its query, and the mime its extension implies', () => {
    const url = 'https://hub/media/crop-12.png?token=x'
    const mime = mediaMimeType(url)
    expect(mime).toBe('image/png')
    expect(mediaFileName(url, undefined, mime)).toBe('crop-12.png')
  })

  it('an extension-less name gains the one the mime implies; a given mime wins', () => {
    expect(mediaMimeType('https://hub/m/12', undefined, 'image/webp')).toBe('image/webp')
    expect(mediaFileName('https://hub/m/12', undefined, 'image/webp')).toBe('12.webp')
    expect(mediaFileName('/?x=1', undefined, 'image/jpeg')).toBe('media.jpg')
  })
})

describe('shareKitMedia', () => {
  const target = { url: 'https://hub/m/a.jpg', headers: { Authorization: 'Bearer t' }, fileName: 'a.jpg', mime: 'image/jpeg' }

  it('native: downloads with the hub credential, then opens the share sheet on the cached file', async () => {
    expect(await shareKitMedia(target)).toBe('shared')
    expect(ctl.downloads[0]!.headers).toEqual({ Authorization: 'Bearer t' })
    expect(ctl.shared).toEqual([{ uri: 'file:///cache/kit-share/a.jpg', mime: 'image/jpeg', fileName: 'a.jpg' }])
  })

  it('native: the name cannot leave the folder or lose its end when the address is decoded', async () => {
    await shareKitMedia({ ...target, fileName: '%2E%2E%2Fa#b.jpg' })
    expect(ctl.downloads[0]!.target).toBe('file:///cache/kit-share/%252E%252E%252Fa%23b.jpg')
    expect(ctl.shared[0]!.fileName).toBe('%2E%2E%2Fa#b.jpg')
  })

  it('a refused download (401) is failed and nothing is shared', async () => {
    ctl.status = 401
    expect(await shareKitMedia(target)).toBe('failed')
    expect(ctl.shared).toEqual([])
  })

  it('a declined share sheet is failed', async () => {
    ctl.accept = false
    expect(await shareKitMedia(target)).toBe('failed')
  })

  it('web: fetches with the credential and reports downloaded', async () => {
    ctl.os = 'web'
    const fetchMock = vi.fn(async () => ({ ok: true, blob: async () => new Blob(['x']) }))
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:1', revokeObjectURL: () => undefined }))
    expect(await shareKitMedia(target)).toBe('downloaded')
    expect(fetchMock).toHaveBeenCalledWith('https://hub/m/a.jpg', { headers: { Authorization: 'Bearer t' } })
    vi.unstubAllGlobals()
  })
})
