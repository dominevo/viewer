/**
 * @vitest-environment jsdom
 *
 * planning#1368: the app's player web view stays on the page it was given, and hands that page the microphone only
 * where a person can talk through it: the hub's protocol chosen and a camera that takes talk.
 */
import { cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { log } from '../../lib/logger.js'
import { type LiveProtocol, useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { mountScreen } from '../../testing/mount.js'
import { LiveViewWebView } from '../LiveViewWebView.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('../../components/camera/StreamPoster.js', () => ({ StreamPoster: () => null }))
const list = vi.hoisted((): { features: readonly string[] } => ({ features: [] }))
vi.mock('../../data/use-cameras.js', async (original) => ({
  ...(await original<typeof import('../../data/use-cameras.js')>()),
  useCameras: () => ({ data: [{ id: 7, features: list.features }] }),
}))

interface Surface {
  readonly source?: { readonly uri: string }
  readonly mediaCapturePermissionGrantType?: string
  readonly onShouldStartLoadWithRequest?: (request: { url: string }) => boolean
}
const view = vi.hoisted((): { props: Surface } => ({ props: {} }))
vi.mock('react-native-webview', async () => {
  const react = await import('react')
  const WebView = react.forwardRef((props: Surface, ref: React.Ref<object>) => {
    view.props = props
    react.useImperativeHandle(ref, () => ({ injectJavaScript: () => undefined, reload: () => undefined, stopLoading: () => undefined }))
    return null
  })
  return { WebView, default: WebView }
})

const choose = (liveProtocol: LiveProtocol): void =>
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol } }))

const mount = (): string => {
  mountScreen(React.createElement(LiveViewWebView, { deviceId: 7 }))
  const uri = view.props.source?.uri
  if (uri === undefined) throw new Error('no page')
  return uri
}

beforeEach(() => {
  view.props = {}
  list.features = []
})
afterEach(() => {
  cleanup()
  choose('webrtc')
  vi.restoreAllMocks()
})

describe('the player web view', () => {
  it('is left as it comes with WebRTC chosen', () => {
    mount()
    expect(view.props.onShouldStartLoadWithRequest).toBeUndefined()
  })

  it('loads its page, again and with another fragment, and nothing else', () => {
    choose('hub')
    const warn = vi.spyOn(log, 'warn')
    const uri = mount()
    const asks = (url: string): boolean | undefined => view.props.onShouldStartLoadWithRequest?.({ url })
    const [bare] = uri.split('#')
    expect([asks(uri), asks(`${bare}#again`)]).toEqual([true, true])
    expect(warn).not.toHaveBeenCalled()

    expect(asks('https://elsewhere.example.test/secret-path')).toBe(false)
    expect(warn).toHaveBeenCalledWith('live', expect.any(String), { tags: { deviceId: 7 } })
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret-path')
  })

  it.each<[LiveProtocol, readonly string[], string | undefined]>([
    ['hub', ['two-way-audio'], 'grant'],
    ['hub', [], undefined],
    ['webrtc', ['two-way-audio'], undefined],
    ['webrtc', [], undefined],
  ])('with %s and a camera with %j: %s', (protocol, features, grant) => {
    choose(protocol)
    list.features = features
    mount()
    expect(view.props.mediaCapturePermissionGrantType).toBe(grant)
  })
})
