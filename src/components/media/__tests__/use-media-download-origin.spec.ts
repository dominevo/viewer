/**
 * @vitest-environment jsdom
 *
 * The phone's download sends the sign-in to the connected hub and nowhere else.
 * The helper used to forward whatever headers its caller passed to ANY address,
 * so a link naming another origin received the hub's token.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook } from '@testing-library/react'

import { clearElectedOrigins, recordElectedOrigin } from '../../../connection/trusted-origins.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { useMediaDownload, type MediaDownloadRequest } from '../use-media-download.js'

interface SentDownload {
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
}

const sent = vi.hoisted((): { calls: SentDownload[] } => ({ calls: [] }))
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  FileSystemSessionType: { BACKGROUND: 0, FOREGROUND: 1 },
  downloadAsync: async (url: string, fileUri: string, options: { headers?: Readonly<Record<string, string>> }) => {
    sent.calls.push({ url, headers: options.headers ?? {} })
    return { uri: fileUri, status: 200, headers: {} }
  },
}))
vi.mock('expo-sharing', () => ({ isAvailableAsync: async () => false, shareAsync: async () => undefined }))
vi.mock('../../ui/confirm.js', () => ({ useNotice: () => () => undefined }))
const connected = vi.hoisted((): { serverUrl: string | null } => ({ serverUrl: 'https://hub.test:8443' }))
vi.mock('../../../data/use-thumb-auth.js', () => ({
  useThumbAuth: () => ({ serverUrl: connected.serverUrl, bearer: null }),
}))

const TOKEN = 'token-abc-123'

function request(url: string): MediaDownloadRequest {
  return { url, fileName: 'clip.mp4', mime: 'video/mp4', headers: { authorization: `Bearer ${TOKEN}`, 'X-Range': 'kept' } }
}

beforeEach(() => setTestPlatform('ios'))
afterEach(() => {
  cleanup()
  sent.calls.length = 0
  connected.serverUrl = 'https://hub.test:8443'
  clearElectedOrigins()
})

describe('the phone download and the sign-in', () => {
  it('sends the sign-in to an address on the connected hub', async () => {
    const { result } = renderHook(() => useMediaDownload())

    expect(await result.current(request('https://hub.test:8443/files/clip-7'))).toBe(true)
    expect(sent.calls).toEqual([
      { url: 'https://hub.test:8443/files/clip-7', headers: { authorization: `Bearer ${TOKEN}`, 'X-Range': 'kept' } },
    ])
  })

  it.each([
    ['another hub', 'https://other-hub.test:8443/files/clip-7'],
    ['a public link', 'https://files.example/clip-7.mp4'],
    ['the same host on another port', 'https://hub.test:9443/files/clip-7'],
    ['the same host over plain http', 'http://hub.test:8443/files/clip-7'],
  ])('still downloads from %s, without the sign-in', async (_name, url) => {
    const { result } = renderHook(() => useMediaDownload())

    expect(await result.current(request(url))).toBe(true)
    expect(sent.calls).toHaveLength(1)
    expect(sent.calls[0]?.url).toBe(url)
    // Only the credential is withheld: any other header is the caller's business.
    expect(sent.calls[0]?.headers).toEqual({ 'X-Range': 'kept' })
    expect(JSON.stringify(sent.calls)).not.toContain(TOKEN)
  })

  it('keeps the sign-in on an address elected for the connected hub', async () => {
    recordElectedOrigin('https://hub.test:8443', 'https://media.test:9443')
    const { result } = renderHook(() => useMediaDownload())

    expect(await result.current(request('https://media.test:9443/files/clip-7'))).toBe(true)
    expect(sent.calls[0]?.headers).toEqual({ authorization: `Bearer ${TOKEN}`, 'X-Range': 'kept' })
  })

  it('an address elected for another hub gets no sign-in', async () => {
    recordElectedOrigin('https://other-hub.test:8443', 'https://media.test:9443')
    const { result } = renderHook(() => useMediaDownload())

    expect(await result.current(request('https://media.test:9443/files/clip-7'))).toBe(true)
    expect(JSON.stringify(sent.calls)).not.toContain(TOKEN)
  })

  it('sends no sign-in anywhere while no hub is connected', async () => {
    connected.serverUrl = null
    const { result } = renderHook(() => useMediaDownload())

    await result.current(request('https://hub.test:8443/files/clip-7'))
    expect(JSON.stringify(sent.calls)).not.toContain(TOKEN)
  })
})
