/**
 * @vitest-environment jsdom
 *
 * The phone's download resolves on ANY answer of the hub and writes its body to the file, so an error page
 * used to reach the share sheet as the photo or the clip (planning#1577).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook } from '@testing-library/react'

import { setTestPlatform } from '../../../testing/platform-control.js'
import { useMediaDownloadOutcome } from '../use-media-download.js'

const hub = vi.hoisted((): { status: number } => ({ status: 200 }))
const shareAsync = vi.hoisted(() => vi.fn(async () => undefined))
const deleteAsync = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  FileSystemSessionType: { BACKGROUND: 0, FOREGROUND: 1 },
  downloadAsync: async (_url: string, fileUri: string) => ({ uri: fileUri, status: hub.status, headers: {} }),
  deleteAsync,
}))
vi.mock('expo-sharing', () => ({ isAvailableAsync: async () => true, shareAsync }))
vi.mock('../../ui/confirm.js', () => ({ useNotice: () => () => undefined }))
vi.mock('../../../data/use-thumb-auth.js', () => ({
  useThumbAuth: () => ({ serverUrl: 'https://hub.test:8443', bearer: null }),
}))

const REQUEST = { url: 'https://hub.test:8443/files/clip-7', fileName: 'clip.mp4', mime: 'video/mp4' }

beforeEach(() => {
  setTestPlatform('ios')
  vi.clearAllMocks()
})
afterEach(() => cleanup())

describe('the phone download and the answer of the hub', () => {
  it.each([[200], [206]])('%i: the file is handed over and kept', async (status) => {
    hub.status = status
    const { result } = renderHook(() => useMediaDownloadOutcome())

    expect(await result.current(REQUEST)).toBe('delivered')
    expect(shareAsync).toHaveBeenCalledWith('file:///cache/clip.mp4', { mimeType: 'video/mp4' })
    expect(deleteAsync).not.toHaveBeenCalled()
  })

  it.each([[304], [401], [404], [500]])('%i: nothing is shared, the caller is told, the error page is removed', async (status) => {
    hub.status = status
    const { result } = renderHook(() => useMediaDownloadOutcome())

    expect(await result.current(REQUEST)).toBe('failed')
    expect(shareAsync).not.toHaveBeenCalled()
    expect(deleteAsync).toHaveBeenCalledWith('file:///cache/clip.mp4', { idempotent: true })
  })
})
