/**
 * @vitest-environment jsdom
 *
 * The page of a switch as it is drawn, against a stand-in hub: what a person who may only look still sees, and what the
 * device's own list of methods takes away.
 */
import type { HeroModel } from '@dominevo/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import React from 'react'

import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { log } from '../../lib/logger.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { kindSample, statusSamples } from '../fixtures/kind-models.js'
import { vehicleStatus } from '../fixtures/status-answers.js'

vi.mock('react-native-webview', async () => {
  const { View } = await import('react-native')
  const ReactMod = await import('react')
  const WebView = () => ReactMod.createElement(View, { testID: 'card-webview' })
  return { __esModule: true, WebView, default: WebView }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

interface Bound {
  readonly capName: string
  readonly implementedMethods?: readonly string[]
}

function open(model: HeroModel, entries: readonly Bound[], hub: HubResponses = {}): void {
  mountScreen(React.createElement(DeviceDetailBody, { deviceId: model.deviceId, deviceName: model.name }), {
    hub: {
      'auth.me': { id: 'u2', username: 'tester', isAdmin: false },
      'deviceManager.listAll': [{ id: model.deviceId, name: model.name, type: model.type, online: true, features: [] }],
      'deviceManager.getBindings': { entries },
      'heroLayout.getHeroModel': model,
      ...hub,
    },
  })
}
const settle = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 30))))
const TOGGLE = 'device-page-motion-trigger.toggle'

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('a run that a person may not touch', () => {
  it.each([
    ['a plug', kindSample('plugArmedGated')],
    ['a generic device', statusSamples().get('genericArmedGated')],
  ])('%s says the time left, without a button', async (_name, model) => {
    if (model === undefined) throw new Error('no sample')
    open(model, [{ capName: 'switch' }])
    expect((await screen.findByTestId('device-page-timer-left')).textContent).toMatch(/^1[12]:\d\d left$/)
    expect(screen.queryByTestId('device-page-timer-stop')).toBeNull()
    expect(screen.queryByTestId('device-page-timer')).toBeNull()
  })

  it('is gone once its time is over', async () => {
    const model = kindSample('plugArmedGated')
    if (model.timedRun === null) throw new Error('no run')
    open({ ...model, timedRun: { ...model.timedRun, activeUntil: Date.now() - 1_000 } }, [{ capName: 'switch' }])
    await screen.findByTestId('device-page')
    expect(screen.queryByTestId('device-page-timer-left')).toBeNull()
  })
})

describe('the switch that follows motion', () => {
  it('is drawn blocked, with the reason, for a person who may not change it', async () => {
    open(kindSample('plugMotionGated'), [{ capName: 'motion-trigger', implementedMethods: ['getStatus', 'setMotionTrigger'] }])
    const toggle = await screen.findByTestId(TOGGLE)
    expect(screen.getByTestId('device-page-note').textContent).toBe('Read only: you do not have permission to command it')
    fireEvent.click(within(toggle).getByText('Off'))
    await settle()
    expect(hubCalls().map((c) => c.path)).not.toContain('motionTrigger.setMotionTrigger')
  })

  it.each([
    ['it is implemented', ['getStatus', 'setMotionTrigger'], true],
    ['the device names no methods', undefined, true],
    ['it is not implemented', ['getStatus'], false],
  ])('is there only when it can be set: %s', async (_name, implementedMethods, there) => {
    open(kindSample('plugMotion'), [{ capName: 'motion-trigger', implementedMethods }])
    await screen.findByTestId('device-page')
    await settle()
    expect(screen.queryByTestId(TOGGLE) !== null).toBe(there)
  })
})

describe('the switch that follows motion, while what the device implements is not known', () => {
  const NOTE = 'Could not check whether motion following can be changed. Trying again.'
  const press = async (): Promise<void> => {
    fireEvent.click(within(screen.getByTestId(TOGGLE)).getByText('Off'))
    await act(async () => void (await vi.advanceTimersByTimeAsync(50)))
  }
  const commanded = (): boolean => hubCalls().some((c) => c.path === 'motionTrigger.setMotionTrigger')
  const bindings = (answer: () => unknown): HubResponses => ({ 'deviceManager.getBindings': answer, 'motionTrigger.setMotionTrigger': null })
  beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }))
  afterEach(() => void vi.useRealTimers())

  it('is in its place and takes no press until the device answers', async () => {
    let tell = (_answer: unknown): void => undefined
    open(kindSample('plugMotion'), [], bindings(() => new Promise((resolve) => (tell = resolve))))
    await screen.findByTestId(TOGGLE)
    await press()
    expect(commanded()).toBe(false)
    expect(screen.queryByTestId('device-page-note')).toBeNull()
    await act(async () => {
      tell({ entries: [{ capName: 'motion-trigger' }] })
      await vi.advanceTimersByTimeAsync(50)
    })
    await press()
    expect(commanded()).toBe(true)
  })

  it('stays blocked and says why when that cannot be read, tells the log once, and is free once it can', async () => {
    const warn = vi.spyOn(log, 'warn')
    let broken = true
    open(kindSample('plugMotion'), [], bindings(() => {
      if (broken) throw new Error('hub busy')
      return { entries: [{ capName: 'motion-trigger' }] }
    }))
    expect((await screen.findByTestId('device-page-note')).textContent).toBe(NOTE)
    await press()
    expect(commanded()).toBe(false)
    await act(async () => void (await vi.advanceTimersByTimeAsync(11_000)))
    expect(screen.getByTestId('device-page-note').textContent).toBe(NOTE)
    expect(warn.mock.calls.filter(([scope, text]) => scope === 'device-page' && text.includes('drawn blocked')).map(([, , data]) => data)).toEqual([
      { tags: { deviceId: kindSample('plugMotion').deviceId }, cap: 'motion-trigger', method: 'setMotionTrigger' },
    ])
    broken = false
    await act(async () => void (await vi.advanceTimersByTimeAsync(11_000)))
    expect(screen.queryByTestId('device-page-note')).toBeNull()
    await press()
    expect(commanded()).toBe(true)
  })
})

describe('a vehicle with a switch', () => {
  it('never says the time of its switch beside a range whose own time is not known', async () => {
    const model = statusSamples().get('vehicleSwitched')
    if (model === undefined) throw new Error('no sample')
    open(model, [{ capName: 'vehicle' }, { capName: 'switch' }], { 'vehicle.getStatus': { ...vehicleStatus(Date.now()), reportedAt: null } })
    const range = await screen.findByText('318 km')
    await settle()
    expect(range).toBeTruthy()
    expect(screen.getByTestId('device-page').textContent).not.toMatch(/40 min/)
    // Its headline is the range: whether it is on is said below.
    expect(screen.getByTestId('device-page-values').textContent).toContain('SwitchOn')
  })

  it('nor the time of a reading of its own', async () => {
    const model = statusSamples().get('vehicleSwitched')
    const [reading] = statusSamples().get('generic')?.measurements ?? []
    if (model === undefined || reading === undefined) throw new Error('no sample')
    open({ ...model, measurement: { ...reading, since: Date.now() - 40 * 60_000 } }, [{ capName: 'vehicle' }], { 'vehicle.getStatus': { ...vehicleStatus(Date.now()), reportedAt: null } })
    await screen.findByText('318 km')
    expect(screen.getByTestId('device-page').textContent).not.toMatch(/40 min/)
  })
})
