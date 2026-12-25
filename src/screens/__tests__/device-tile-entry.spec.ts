/**
 * @vitest-environment jsdom
 *
 * The Tile button of a device's page (planning#1420): drawn only once the hub has answered, to an administrator, that
 * the device offers a choice. An older hub (no such method), a device with nothing to choose and a viewer account draw
 * no button; the page swaps the card for the section in place and back, and the card's document stays mounted.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { fanOptions, FAN_ID, FAN_NAME, FAN_TILE } from '../../device-tile-choice/fixtures/tile-choice-fixtures.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { DeviceDetailScreen } from '../DeviceDetailScreen.js'

vi.mock('react-native-webview', async () => {
  const { View } = await import('react-native')
  const ReactMod = await import('react')
  const WebView = ReactMod.forwardRef((_props: { readonly [key: string]: unknown }, ref: React.Ref<unknown>) => {
    ReactMod.useImperativeHandle(ref, () => ({ injectJavaScript: (): void => undefined }))
    return ReactMod.createElement(View, { testID: 'card-webview' })
  })
  return { __esModule: true, WebView, default: WebView }
})

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const ADMIN = { id: 'u1', username: 'tester', isAdmin: true }
const VIEWER = { id: 'u2', username: 'guest', isAdmin: false }

const BASE: HubResponses = {
  'deviceManager.listAll': [{ id: FAN_ID, name: FAN_NAME, type: 'fan', online: true, features: ['fan'], addonId: 'provider-a' }],
  'deviceTiles.getTiles': { unchanged: false, tiles: [FAN_TILE], revision: 'r' },
}

function mountFan(hub: HubResponses): void {
  mountScreen(React.createElement(DeviceDetailScreen, { deviceId: FAN_ID, deviceName: FAN_NAME, deviceType: 'fan' }), {
    hub: { ...BASE, ...hub },
  })
}

const asked = (path: string): number => hubCalls().filter((call) => call.path === path).length

afterEach(() => cleanup())

describe('the Tile button of a device page', () => {
  it('opens the section in place over the mounted card, and goes back', async () => {
    mountFan({ 'auth.me': ADMIN, 'deviceTiles.getTileChoice': fanOptions() })
    const card = await screen.findByTestId('card-webview')
    fireEvent.click(await screen.findByTestId('device-tile-open'))
    expect(await screen.findByTestId('tile-choice-row-value')).toBeTruthy()
    expect(screen.queryByTestId('device-tile-open')).toBeNull()
    expect(screen.getByTestId('card-webview')).toBe(card)
    fireEvent.click(screen.getByTestId('device-tile-back'))
    expect(screen.queryByTestId('device-tile-section')).toBeNull()
    expect(screen.getByTestId('device-tile-open')).toBeTruthy()
    expect(screen.getByTestId('card-webview')).toBe(card)
  })

  it('is not drawn on a hub that has no such method', async () => {
    mountFan({ 'auth.me': ADMIN })
    await waitFor(() => expect(asked('deviceTiles.getTileChoice')).toBe(1))
    await waitFor(() => expect(screen.getByTestId('card-webview')).toBeTruthy())
    expect(screen.queryByTestId('device-tile-open')).toBeNull()
  })

  it('is not drawn for a device the hub says has nothing to choose', async () => {
    mountFan({ 'auth.me': ADMIN, 'deviceTiles.getTileChoice': null })
    await waitFor(() => expect(asked('deviceTiles.getTileChoice')).toBe(1))
    expect(screen.queryByTestId('device-tile-open')).toBeNull()
  })

  it('is neither asked nor drawn for a viewer account', async () => {
    mountFan({ 'auth.me': VIEWER, 'deviceTiles.getTileChoice': fanOptions() })
    await waitFor(() => expect(asked('auth.me')).toBe(1))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(asked('deviceTiles.getTileChoice')).toBe(0)
    expect(screen.queryByTestId('device-tile-open')).toBeNull()
  })
})
