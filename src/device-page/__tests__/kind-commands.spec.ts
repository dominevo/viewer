/**
 * @vitest-environment jsdom
 *
 * What the pages of a lamp, a lock, a setting, a fan and a siren send, and what they ask first, against a stand-in hub.
 */
import type { HeroModel } from '@dominevo/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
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
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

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
const settle = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 20))))

afterEach(cleanup)

describe('commands of the kinds with a page part', () => {
  it('a lamp takes a colour at once, and none while it is off', async () => {
    open(kindSample('lamp'), { 'color.setColor': {} })
    await press('color.swatch.106-168-255')
    await waitFor(() => expect(sent('color.setColor')).toEqual([{ deviceId: 9130, color: { mode: 'rgb', rgb: { r: 106, g: 168, b: 255 } } }]))
    cleanup()
    open(kindSample('lampOff'))
    await screen.findByTestId('device-page-swatches')
    expect(inert('color.swatch.106-168-255')).toBe(true)
  })

  it('a lock sends neither its unlock nor its latch before the answer', async () => {
    open(kindSample('lock'), { 'lockControl.unlock': {}, 'lockControl.open': {} })
    await press('lock.open')
    expect(await screen.findByText('Open latch: Sample lock')).toBeTruthy()
    expect(sent('lockControl.open')).toEqual([])
    cleanup()
    open(kindSample('lock'), { 'lockControl.unlock': {} })
    await press('lock.unlock')
    await settle()
    expect(sent('lockControl.unlock')).toEqual([])
  })

  it('a lock with its door open does not take the bolt, and says why', async () => {
    open(kindSample('lockOpenDoor'))
    expect(await screen.findByTestId('device-page-note')).toBeTruthy()
    expect(inert('lock.lock')).toBe(true)
    expect(inert('lock.open')).toBe(false)
  })

  it('a setting moves by its exact step', async () => {
    open(kindSample('number'), { 'control.setValue': {} })
    await press('control.value-up')
    await waitFor(() => expect(sent('control.setValue')).toEqual([{ deviceId: 9150, control: { kind: 'numeric', value: 50 } }]))
  })

  it('a fan axis sends the hub\'s own angle and shows the refusal it answers', async () => {
    open(kindSample('fan'), { 'fanControl.setOscillationAxis': { status: 'refused', reason: 'out-of-range', detail: 'The angle is out of range', applied: [] } })
    await press('fan.axis.horizontal.from-up')
    await waitFor(() => expect(sent('fanControl.setOscillationAxis')).toEqual([{ deviceId: 9160, axis: 'horizontal', sweepFrom: -40 }]))
    expect((await screen.findByTestId('device-page-failed-fan.axis.horizontal')).textContent).toBe('The angle is out of range')
  })

  it('a siren asks before it sounds and stops at once', async () => {
    open(kindSample('siren'), { 'siren.trigger': {} })
    await press('siren.sound')
    expect(await screen.findByText('Sound: Sample siren')).toBeTruthy()
    expect(sent('siren.trigger')).toEqual([])
    cleanup()
    open(kindSample('sirenSounding'), { 'siren.stop': {} })
    expect((await screen.findByTestId('device-page-siren-left')).textContent).toContain('~1:')
    await press('siren.stop')
    await waitFor(() => expect(sent('siren.stop')).toEqual([{ deviceId: 9171 }]))
  })
})
