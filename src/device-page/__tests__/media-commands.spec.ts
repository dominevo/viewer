/**
 * @vitest-environment jsdom
 *
 * What the page of a media player sends, against a stand-in hub (planning#1422).
 */
import type { HeroModel } from '@dominevo/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import React from 'react'

import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { kindSample } from '../fixtures/kind-models.js'

vi.mock('react-native-webview', async () => {
  const { View } = await import('react-native')
  const ReactMod = await import('react')
  const WebView = () => ReactMod.createElement(View, { testID: 'card-webview' })
  return { __esModule: true, WebView, default: WebView }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

function open(model: HeroModel, hub: HubResponses = {}): void {
  mountScreen(React.createElement(DeviceDetailBody, { deviceId: model.deviceId, deviceName: model.name }), {
    hub: {
      'auth.me': { id: 'u2', username: 'guest', isAdmin: false },
      'deviceManager.listAll': [{ id: model.deviceId, name: model.name, type: model.type, online: true, features: [] }],
      'heroLayout.getHeroModel': model,
      ...hub,
    },
  })
}
const sent = (path: string): readonly unknown[] => hubCalls().filter((c) => c.path === path).map((c) => c.input)
const press = async (id: string): Promise<void> => void fireEvent.click(await screen.findByTestId(`device-page-${id}`))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('commands of a media player', () => {
  it.each([
    ['playback.pause', 'mediaPlayer.pause', {}],
    ['playback.next', 'mediaPlayer.next', {}],
    ['own-power.off', 'mediaPlayer.turnOff', {}],
  ] as const)('%s is sent at once', async (id, path, args) => {
    open(kindSample('media'), { [path]: null })
    await press(id)
    await waitFor(() => expect(sent(path)).toEqual([{ deviceId: 9220, ...args }]))
  })

  it('mutes', async () => {
    open(kindSample('media'), { 'mediaPlayer.setMute': null })
    fireEvent.click(within(await screen.findByTestId('device-page-volume.mute')).getByText('On'))
    await waitFor(() => expect(sent('mediaPlayer.setMute')).toEqual([{ deviceId: 9220, muted: true }]))
  })

  it('changes the source', async () => {
    open(kindSample('media'), { 'mediaPlayer.selectSource': null })
    fireEvent.click(within(await screen.findByTestId('device-page-source.pick')).getByText('Bluetooth'))
    await waitFor(() => expect(sent('mediaPlayer.selectSource')).toEqual([{ deviceId: 9220, source: 'Bluetooth' }]))
  })

  it('moves the track by whole seconds, and says why when the player refuses', async () => {
    open(kindSample('mediaPaused'), { 'mediaPlayer.seek': () => { throw new Error('receiver not connected') } })
    fireEvent.keyDown(await screen.findByTestId('device-page-track.position'), { key: 'ArrowRight' })
    await waitFor(() => expect(sent('mediaPlayer.seek')).toEqual([{ deviceId: 9221, position: 63_000 }]))
    expect(await screen.findByText(/receiver not connected/)).toBeTruthy()
    // Refused: the bar is where the player says it is.
    expect(screen.getByTestId('device-page-seek-at').textContent).toBe('1:02')
  })

  it('shows a person who may only look where the track is, and moves nothing', async () => {
    open(kindSample('mediaGated'), { 'mediaPlayer.seek': null })
    const bar = await screen.findByTestId('device-page-track.position')
    expect(bar.getAttribute('tabindex')).toBe('-1')
    fireEvent.keyDown(bar, { key: 'ArrowRight' })
    expect(sent('mediaPlayer.seek')).toEqual([])
    expect(screen.getByTestId('device-page-seek-at').textContent).toMatch(/^1:0/)
  })

  it('has no key for what the player does not take', async () => {
    open(kindSample('mediaPlain'))
    await screen.findByTestId('device-page')
    for (const id of ['playback.next', 'playback.previous', 'volume.level', 'volume.mute', 'source.pick', 'track.position', 'own-power.off']) expect(screen.queryByTestId(`device-page-${id}`)).toBeNull()
  })
})
