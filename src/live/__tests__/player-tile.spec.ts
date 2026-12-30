/**
 * @vitest-environment jsdom
 *
 * A player that is a tile (`isTile`, planning#1696) keeps no screen awake, is not the camera's talk target and
 * leaves the camera's debug numbers alone. Every other player does all of it, as before.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import React from 'react'

import '../../app/i18n.js'
import { mountScreen } from '../../testing/mount.js'
import { getEmbedChannel } from '../embed-channel.js'
import { LiveView } from '../LiveView.web.js'
import { LiveViewWebView } from '../LiveViewWebView.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { useStreamDebugStore } from '../../store/stream-debug-store.js'

const view = vi.hoisted((): { grant: string | undefined } => ({ grant: undefined }))
vi.mock('react-native-webview', async () => {
  const react = await import('react')
  const WebView = react.forwardRef((props: { mediaCapturePermissionGrantType?: string }, ref: React.Ref<object>) => {
    view.grant = props.mediaCapturePermissionGrantType
    react.useImperativeHandle(ref, () => ({ injectJavaScript: () => undefined, reload: () => undefined, stopLoading: () => undefined }))
    return null
  })
  return { WebView, default: WebView }
})
vi.mock('../../components/camera/StreamPoster.js', () => ({ StreamPoster: () => null }))
vi.mock('../../data/use-cameras.js', async (original) => ({
  ...(await original<typeof import('../../data/use-cameras.js')>()),
  useCameras: () => ({ data: [7, 8, 9].map((id) => ({ id, features: ['two-way-audio'] })) }),
}))
const choose = (liveProtocol: 'webrtc' | 'hub'): void =>
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol } }))

const wakeLock = vi.hoisted(() => ({ asked: [] as boolean[] }))
vi.mock('../use-screen-wake-lock.js', () => ({
  useScreenWakeLock: (isWanted = true) => {
    wakeLock.asked.push(isWanted)
  },
}))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(() => {
  cleanup()
  choose('webrtc')
  vi.restoreAllMocks()
  wakeLock.asked = []
})

describe('the web player', () => {
  it('of a camera page holds the screen and is the talk target', () => {
    mountScreen(React.createElement(LiveView, { deviceId: 7 }))
    expect(new Set(wakeLock.asked)).toEqual(new Set([true]))
    expect(getEmbedChannel(7)).toBeDefined()
  })

  it('of a tile does neither', () => {
    mountScreen(React.createElement(LiveView, { deviceId: 8, isTile: true }))
    expect(new Set(wakeLock.asked)).toEqual(new Set([false]))
    expect(getEmbedChannel(8)).toBeUndefined()
  })

  it('a tile does not take the talk target from the camera page', () => {
    mountScreen(React.createElement(LiveView, { deviceId: 9 }))
    const page = getEmbedChannel(9)
    mountScreen(React.createElement(LiveView, { deviceId: 9, isTile: true }))
    expect(getEmbedChannel(9)).toBe(page)
  })
})

describe('the app\'s player on the hub protocol', () => {
  it('of a camera page is the talk target and may have the microphone; of a tile, neither', () => {
    choose('hub')
    mountScreen(React.createElement(LiveViewWebView, { deviceId: 7 }))
    expect([getEmbedChannel(7) !== undefined, view.grant]).toEqual([true, 'grant'])
    mountScreen(React.createElement(LiveViewWebView, { deviceId: 8, isTile: true }))
    expect([getEmbedChannel(8), view.grant]).toEqual([undefined, undefined])
  })
})

describe.each([['app', LiveViewWebView], ['browser', LiveView]] as const)('the debug numbers of a camera, %s', (_name, Player) => {
  it('go when its page goes, and stay when a tile goes', () => {
    const clear = vi.spyOn(useStreamDebugStore.getState(), 'clear')
    mountScreen(React.createElement(Player, { deviceId: 9, isTile: true })).unmount()
    expect(clear).not.toHaveBeenCalled()
    mountScreen(React.createElement(Player, { deviceId: 9 })).unmount()
    expect(clear).toHaveBeenCalledWith(9)
  })
})
