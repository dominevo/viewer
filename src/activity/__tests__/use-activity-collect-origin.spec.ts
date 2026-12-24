/**
 * @vitest-environment jsdom
 *
 * An export's address comes from the hub and may be absolute. The session
 * sign-in rides only an address on the connected hub: download and share, on
 * the phone and in the browser.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook } from '@testing-library/react'

import { clearElectedOrigins, recordElectedOrigin } from '../../connection/trusted-origins.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import type { DisplayItem } from '../hub-jobs-model.js'
import { useActivityCollect } from '../use-activity-collect.js'

interface SentRequest {
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
}

const TOKEN = 'token-abc-123'
const ON_HUB = 'https://hub.test:8443/exports/e1.mp4'
const ELSEWHERE = 'https://other-hub.test:8443/exports/e1.mp4'

const resolved = vi.hoisted((): { url: string } => ({ url: '' }))
const sent = vi.hoisted((): { calls: SentRequest[] } => ({ calls: [] }))
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  FileSystemSessionType: { BACKGROUND: 0, FOREGROUND: 1 },
  downloadAsync: async (url: string, fileUri: string, options: { headers?: Readonly<Record<string, string>> }) => {
    sent.calls.push({ url, headers: options.headers ?? {} })
    return { uri: fileUri, status: 200, headers: {} }
  },
}))
vi.mock('expo-sharing', () => ({ isAvailableAsync: async () => false, shareAsync: async () => undefined }))
vi.mock('../../lib/share-file.js', () => ({ shareFile: async () => true, saveFile: async () => true }))
vi.mock('../../components/ui/confirm.js', () => ({ useNotice: () => () => undefined }))
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ token: 'token-abc-123' }) }))
vi.mock('../../data/use-thumb-auth.js', () => ({
  useThumbAuth: () => ({ serverUrl: 'https://hub.test:8443', bearer: null }),
}))
vi.mock('../../data/use-exports.js', () => ({ useResolveDownloadUrl: () => async () => resolved.url }))

const ITEM: DisplayItem = {
  kind: 'hub-job',
  id: 'hub:j1',
  jobId: 'j1',
  jobKind: 'export',
  titleKey: 'v2.activity.title',
  titleParams: {},
  state: 'done',
  failureMessage: null,
  progress: null,
  cancellable: false,
  createdAt: 1,
  finishedAt: 2,
  exportId: 'e1',
}

/** The browser's `fetch`, recording what each request carried. */
function recordFetch(): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const headers: Record<string, string> = {}
    new Headers(init?.headers).forEach((value, name) => {
      headers[name] = value
    })
    sent.calls.push({ url: String(input), headers })
    return new Response(new Blob(['x']), { status: 200 })
  })
  // jsdom has no object URLs; the shared file is stubbed, so any string will do.
  Reflect.set(URL, 'createObjectURL', () => 'blob:local')
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  sent.calls.length = 0
  Reflect.deleteProperty(URL, 'createObjectURL')
  clearElectedOrigins()
  setTestPlatform('ios')
})

describe.each([
  ['download on the phone', 'ios', 'download'],
  ['share on the phone', 'ios', 'share'],
  ['share in the browser', 'web', 'share'],
] as const)('%s', (_name, platform, action) => {
  it('carries the session sign-in to the connected hub', async () => {
    setTestPlatform(platform)
    recordFetch()
    resolved.url = ON_HUB
    const { result } = renderHook(() => useActivityCollect())

    expect(await result.current[action](ITEM)).toBe(true)
    expect(sent.calls).toHaveLength(1)
    expect(sent.calls[0]?.url).toBe(ON_HUB)
    expect(Object.values(sent.calls[0]?.headers ?? {})).toEqual([`Bearer ${TOKEN}`])
  })

  it('keeps the sign-in on an address elected for the connected hub', async () => {
    setTestPlatform(platform)
    recordFetch()
    recordElectedOrigin(new URL(ON_HUB).origin, new URL(ELSEWHERE).origin)
    resolved.url = ELSEWHERE
    const { result } = renderHook(() => useActivityCollect())

    expect(await result.current[action](ITEM)).toBe(true)
    expect(sent.calls[0]?.url).toBe(ELSEWHERE)
    expect(Object.values(sent.calls[0]?.headers ?? {})).toEqual([`Bearer ${TOKEN}`])
  })

  it('still fetches an address elsewhere, without the sign-in', async () => {
    setTestPlatform(platform)
    recordFetch()
    resolved.url = ELSEWHERE
    const { result } = renderHook(() => useActivityCollect())

    expect(await result.current[action](ITEM)).toBe(true)
    expect(sent.calls).toHaveLength(1)
    expect(sent.calls[0]?.url).toBe(ELSEWHERE)
    expect(JSON.stringify(sent.calls)).not.toContain(TOKEN)
  })
})
