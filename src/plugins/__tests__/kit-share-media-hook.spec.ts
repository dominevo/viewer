/**
 * @vitest-environment jsdom
 *
 * `useKitShareMedia` as a plugin calls it: the hub credential goes to the hub's own origin and to no
 * other, and a throw anywhere in the hook is `failed`, never a rejection.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, render } from '@testing-library/react'

const ctl = vi.hoisted(() => ({ downloads: [] as { url: string; headers: Record<string, string> }[] }))

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }))
vi.mock('../../lib/logger.js', () => ({ log: { warn: () => undefined, info: () => undefined, debug: () => undefined, error: () => undefined } }))
vi.mock('../../lib/share-file.js', () => ({ shareFile: async () => true, saveFile: async () => true }))
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ token: 'secret-token' }) }))
vi.mock('../../data/use-thumb-auth.js', () => ({ useThumbAuth: () => ({ serverUrl: 'https://hub.example:8443' }) }))
vi.mock('../../data/snapshot-image-auth.js', () => ({ shouldAttachSnapshotBearer: () => true, snapshotPageOrigin: () => null }))
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  FileSystemSessionType: { FOREGROUND: 1 },
  deleteAsync: async () => undefined,
  makeDirectoryAsync: async () => undefined,
  downloadAsync: async (url: string, target: string, opts: { headers: Record<string, string> }) => {
    ctl.downloads.push({ url, headers: opts.headers })
    return { uri: target, status: 200 }
  },
}))

import { useKitShareMedia, type KitShareMedia } from '../kit-share-media.js'

beforeEach(() => {
  ctl.downloads = []
})
afterEach(cleanup)

function mountHook(): KitShareMedia {
  const box: { current: KitShareMedia | null } = { current: null }
  function Probe(): null {
    box.current = useKitShareMedia()
    return null
  }
  render(React.createElement(Probe))
  return box.current!
}

describe('useKitShareMedia credentials', () => {
  it('a hub path and a same-origin URL carry the bearer', async () => {
    const media = mountHook()
    await act(async () => {
      await media.share({ url: '/media/a.jpg' })
      await media.share({ url: 'https://hub.example:8443/media/b.jpg' })
    })
    expect(ctl.downloads.map((d) => d.headers)).toEqual([{ Authorization: 'Bearer secret-token' }, { Authorization: 'Bearer secret-token' }])
  })

  it('a URL on another origin is fetched with NO Authorization header', async () => {
    const media = mountHook()
    await act(async () => {
      await media.share({ url: 'https://cdn.elsewhere.example/media/a.jpg' })
      await media.share({ url: 'https://hub.example:9999/media/a.jpg' })
    })
    expect(ctl.downloads).toHaveLength(2)
    for (const d of ctl.downloads) expect(d.headers).toEqual({})
  })

  it('never rejects: a malformed request resolves failed', async () => {
    const media = mountHook()
    let result: string | undefined
    await act(async () => {
      result = await media.share({ url: undefined as unknown as string }) // plugin-boundary: a plugin may hand anything
    })
    expect(result).toBe('failed')
  })
})
