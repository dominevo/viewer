/**
 * @vitest-environment jsdom
 *
 * `useKitShareMedia().shareTemporary` as an app calls it (planning#1577): the hub's credential goes only to the hub,
 * the file keeps the name the app gave, and the app's start clears what a killed share left.
 */
import React from 'react'
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { TemporaryShareTarget } from '../kit-share-temporary.js'

const ctl = vi.hoisted(() => ({ os: 'ios' as 'ios' | 'web', targets: [] as unknown[], sweeps: 0 }))

vi.mock('react-native', () => ({ Platform: { get OS() { return ctl.os } } }))
vi.mock('../../lib/logger.js', () => ({ log: { warn: () => undefined, info: () => undefined, debug: () => undefined, error: () => undefined } }))
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ token: 'secret-token' }) }))
vi.mock('../../data/use-thumb-auth.js', () => ({ useThumbAuth: () => ({ serverUrl: 'https://hub.example:8443' }) }))
vi.mock('../../data/snapshot-image-auth.js', () => ({ shouldAttachSnapshotBearer: () => true, snapshotPageOrigin: () => null }))
vi.mock('../../share/share-inbox.js', () => ({ purgeExpiredInboxes: async () => undefined }))
vi.mock('../../share/share-native.js', () => ({ consumeShareIntent: async () => null, onShareInbox: () => () => undefined }))
vi.mock('../kit-share-temporary.js', () => ({
  canShareFile: () => true,
  shareTemporaryCopy: async (target: TemporaryShareTarget) => (ctl.targets.push(target), 'shared'),
  sweepTemporaryShares: async () => void (ctl.sweeps += 1),
}))

import { useKitShareMedia } from '../kit-share-media.js'
import { ShareIntakeBridge } from '../../share/ShareIntakeBridge.js'

beforeEach(() => {
  ctl.os = 'ios'
  ctl.targets = []
  ctl.sweeps = 0
})
afterEach(cleanup)

describe('useKitShareMedia().shareTemporary', () => {
  it('sends the credential to the hub only, and keeps the name and type the app gave', async () => {
    const { result } = renderHook(() => useKitShareMedia())
    await act(async () => {
      await result.current.shareTemporary({ url: '/addon/net-tools/download/h/s?path=README', fileName: 'README' })
      await result.current.shareTemporary({ url: 'https://elsewhere.example/a.pdf' })
      await result.current.shareTemporary({ url: '/f?path=x', fileName: '../app.conf', mimeType: 'text/plain' })
    })
    expect(ctl.targets).toEqual([
      { url: 'https://hub.example:8443/addon/net-tools/download/h/s?path=README', headers: { Authorization: 'Bearer secret-token' }, fileName: 'README', mime: 'application/octet-stream' },
      { url: 'https://elsewhere.example/a.pdf', headers: undefined, fileName: 'a.pdf', mime: 'application/pdf' },
      { url: 'https://hub.example:8443/f?path=x', headers: { Authorization: 'Bearer secret-token' }, fileName: '_app.conf', mime: 'text/plain' },
    ])
  })
})

describe('the start of the app', () => {
  it('clears the copies a killed app left on a phone, and has none to clear on the web', () => {
    render(React.createElement(ShareIntakeBridge))
    expect(ctl.sweeps).toBe(1)
    cleanup()
    ctl.os = 'web'
    render(React.createElement(ShareIntakeBridge))
    expect(ctl.sweeps).toBe(1)
  })
})
