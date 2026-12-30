/**
 * @vitest-environment jsdom
 *
 * planning#1368: the camera page says why a recording is not shown over the hub's own live connection, where the
 * timeline says such things, and only while somebody asks for a recording.
 */
import { act, cleanup, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import '../../../app/i18n.js'
import { forgetLivePlane, learnLivePlane } from '../../../connection/live-plane/live-plane.js'
import { useDeviceSettingsStore } from '../../../store/device-settings-store.js'
import { deliverLayout } from '../../../testing/layout-control.js'
import { mountScreen } from '../../../testing/mount.js'
import { emitWebViewMessage, resetWebViewStub } from '../../../testing/webview-control.js'
import { CameraDetailScreen } from '../../CameraDetailScreen.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = {
  'deviceManager.listAll': [{ id: 1, name: 'Camera 1', type: 'camera', isCamera: true, online: true, features: [] }],
}
const TEXT = 'You do not have access to the recordings of this camera'

async function openPage(liveProtocol: 'hub' | 'webrtc', initialSeekMs?: number): Promise<void> {
  resetWebViewStub()
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol } }))
  learnLivePlane(async () => 'offered')
  await act(async () => undefined)
  mountScreen(React.createElement(CameraDetailScreen, { deviceId: 1, initialSeekMs }), { hub: HUB })
  await screen.findByTestId('timeline-chrome')
  deliverLayout(document.body, { width: 390, height: 600 })
  await act(async () => emitWebViewMessage({ type: 'state', state: 'playing', deviceId: 1 }))
  if (initialSeekMs !== undefined) {
    await act(async () => {
      emitWebViewMessage({ type: 'recState', state: 'playing' })
      emitWebViewMessage({ type: 'position', positionMs: initialSeekMs })
    })
  }
  await act(async () =>
    emitWebViewMessage({ type: 'liveNotes', deviceId: 1, quality: null, sound: null, recorded: 'recorded-not-allowed' }),
  )
}
afterEach(() => {
  cleanup()
  forgetLivePlane()
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'webrtc' } }))
})

it('says it in a recording', async () => {
  await openPage('hub', Date.now() - 3_600_000)
  expect(screen.getByText(TEXT)).toBeTruthy()
})

it.each([
  ['at live', 'hub', undefined],
  ['with WebRTC chosen', 'webrtc', Date.now() - 3_600_000],
] as const)('says nothing %s', async (_, protocol, atMs) => {
  await openPage(protocol, atMs)
  expect(screen.queryByText(TEXT)).toBeNull()
})
