/**
 * @vitest-environment jsdom
 *
 * What the page of a thermostat sends, against a stand-in hub (planning#1422).
 */
import type { HeroModel } from '@dominevo/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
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
const inert = (id: string): boolean => screen.getByTestId(`device-page-${id}`).getAttribute('aria-disabled') === 'true'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('commands of a thermostat', () => {
  it('sets the target one step on', async () => {
    open(kindSample('climate'), { 'climateControl.setTarget': {} })
    await press('climate.target-up')
    await waitFor(() => expect(sent('climateControl.setTarget')).toEqual([{ deviceId: 9180, target: 22.5 }]))
  })

  it('sends both ends of a band, whichever moved', async () => {
    open(kindSample('climateBand'), { 'climateControl.setTargetRange': {} })
    await press('climate.band.high-down')
    await waitFor(() => expect(sent('climateControl.setTargetRange')).toEqual([{ deviceId: 9183, targetLow: 20, targetHigh: 23.5 }]))
  })

  it('a band that was just sent is where the next step starts', async () => {
    // The device goes on reporting 24.
    open(kindSample('climateBand'), { 'climateControl.setTargetRange': {} })
    await press('climate.band.high-down')
    await waitFor(() => expect(sent('climateControl.setTargetRange')).toHaveLength(1))
    await waitFor(() => expect(inert('climate.band.high-down')).toBe(false))
    expect(screen.getByText('23.5°')).toBeTruthy()
    await press('climate.band.high-down')
    await waitFor(() => expect(sent('climateControl.setTargetRange')).toEqual([
      { deviceId: 9183, targetLow: 20, targetHigh: 23.5 },
      { deviceId: 9183, targetLow: 20, targetHigh: 23 },
    ]))
    // The other end goes with what was sent of this one.
    await waitFor(() => expect(inert('climate.band.low-up')).toBe(false))
    await press('climate.band.low-up')
    await waitFor(() => expect(sent('climateControl.setTargetRange')).toContainEqual({ deviceId: 9183, targetLow: 20.5, targetHigh: 23 }))
  })

  it('a refused band goes back to the device’s own', async () => {
    open(kindSample('climateBand'), { 'climateControl.setTargetRange': () => { throw new Error('compressor locked') } })
    await press('climate.band.high-down')
    expect(await screen.findByText(/compressor locked/)).toBeTruthy()
    expect(screen.getByText('24°')).toBeTruthy()
  })

  it('returns to the mode it remembers at once, and asks which when it remembers none', async () => {
    open(kindSample('climateOff'), { 'climateControl.setMode': {} })
    await press('own-power.on')
    await waitFor(() => expect(sent('climateControl.setMode')).toEqual([{ deviceId: 9185, mode: 'heat' }]))
    cleanup()
    open(kindSample('climateOffNoMemory'), { 'climateControl.setMode': {} })
    await press('own-power.on')
    fireEvent.click(await screen.findByText('Cooling'))
    await waitFor(() => expect(sent('climateControl.setMode')).toContainEqual({ deviceId: 9186, mode: 'cool' }))
    expect(sent('climateControl.setMode')).not.toContainEqual({ deviceId: 9186, mode: 'auto' })
  })

  it('while it is off the target takes no press', async () => {
    open(kindSample('climateOff'))
    await screen.findByTestId('device-page-climate')
    expect(inert('climate.target-up')).toBe(true)
  })
})
