/**
 * @vitest-environment jsdom
 *
 * A device's detail mounted against a stand-in hub: the app's own page for the kinds it draws, the hub's card for the
 * others, placeholders before the hub has said which. A command shows it is running, keeps the hub's reason when it is
 * refused, and asks first where the model says so.
 */
import type { HeroModel } from '@dominevo/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import React from 'react'

import { armDeviceCardConfirm, dropDeviceCard, presentDeviceCard } from '../../device-embed/device-card-session.js'
import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { kindSample } from '../fixtures/kind-models.js'
import { act as heroAct, cover, failedAutomation, heater, modelOf, sensor, tx, unknownHeater, vacuum, waterHeater } from '../fixtures/device-models.js'

vi.mock('react-native-webview', async () => {
  const { View } = await import('react-native')
  const ReactMod = await import('react')
  const WebView = () => ReactMod.createElement(View, { testID: 'card-webview' })
  return { __esModule: true, WebView, default: WebView }
})
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const ADMIN = { id: 'u1', username: 'tester', isAdmin: true }
const PERSON = { id: 'u2', username: 'guest', isAdmin: false }

function open(model: HeroModel | null, hub: HubResponses = {}, onOwnChoice?: () => void): void {
  const id = model?.deviceId ?? 9100
  mountScreen(React.createElement(DeviceDetailBody, { deviceId: id, deviceName: model?.name ?? 'Sample', onOwnChoice }), {
    hub: {
      'auth.me': PERSON,
      'deviceManager.listAll': [{ id, name: model?.name ?? 'Sample', type: model?.type ?? 'cover', online: true, features: [] }],
      'heroLayout.getHeroModel': model,
      ...hub,
    },
  })
}

const sent = (path: string): readonly unknown[] => hubCalls().filter((c) => c.path === path).map((c) => c.input)
const inert = (el: HTMLElement): boolean => el.getAttribute('aria-disabled') === 'true'
const settle = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 20))))

afterEach(() => {
  cleanup()
  dropDeviceCard()
})

describe('which detail a device gets', () => {
  it('draws the page for a kind the model describes, and no web card', async () => {
    open(cover)
    expect(await screen.findByTestId('device-page')).toBeTruthy()
    expect(screen.queryByTestId('card-webview')).toBeNull()
  })

  it('keeps the web card for every other kind', async () => {
    open(modelOf(9120, 'climate', 'Sample thermostat', ['thermometer', 'primary'], 'on', tx('On')))
    expect(await screen.findByTestId('card-webview')).toBeTruthy()
    expect(screen.queryByTestId('device-page')).toBeNull()
  })

  it('draws placeholders, neither look, until the hub has answered', async () => {
    open(cover, { 'heroLayout.getHeroModel': () => new Promise(() => undefined) })
    await settle()
    expect(screen.getByTestId('device-page-loading')).toBeTruthy()
    expect(screen.queryByTestId('device-page')).toBeNull()
    expect(screen.queryByTestId('card-webview')).toBeNull()
  })

  it('falls back to the web card when the hub cannot give a model', async () => {
    open(cover, {
      'heroLayout.getHeroModel': () => {
        throw new Error('boom')
      },
    })
    expect(await screen.findByTestId('card-webview')).toBeTruthy()
  })
})

describe('commands of a device page', () => {
  it('a plug restarts only after a question that names it, and an unknown one offers both commands', async () => {
    open(kindSample('plug'))
    fireEvent.click(await screen.findByTestId('device-page-switch.power-cycle'))
    expect(await screen.findByText('Restart: Sample plug')).toBeTruthy()
    expect(sent('switch.powerCycle')).toEqual([])
    cleanup()
    open(kindSample('plugUnknown'))
    expect(await screen.findByTestId('device-page-own-power.on')).toBeTruthy()
    expect(screen.getByTestId('device-page-own-power.off')).toBeTruthy()
  })

  it('sends the model\'s own call, shows it running and holds the others until the device is read back', async () => {
    let answer: (v: unknown) => void = () => undefined
    open(vacuum, { 'vacuumControl.pause': () => new Promise((resolve) => { answer = resolve }) })
    fireEvent.click(await screen.findByTestId('device-page-vacuum.pause'))
    await waitFor(() => expect(sent('vacuumControl.pause')).toEqual([{ deviceId: 9104 }]))
    expect(within(screen.getByTestId('device-page-vacuum.pause')).getByRole('progressbar')).toBeTruthy()
    expect(inert(screen.getByTestId('device-page-vacuum.locate'))).toBe(true)
    const before = sent('heroLayout.getHeroModel').length
    await act(async () => answer({}))
    await waitFor(() => expect(inert(screen.getByTestId('device-page-vacuum.locate'))).toBe(false))
    expect(sent('heroLayout.getHeroModel').length).toBeGreaterThan(before)
  })

  it('a refused command says why, at the control it belongs to', async () => {
    open(vacuum, {
      'vacuumControl.locate': () => {
        throw new Error('The robot is lifted')
      },
    })
    fireEvent.click(await screen.findByTestId('device-page-vacuum.locate'))
    expect((await screen.findByRole('alert')).textContent).toContain('The robot is lifted')
    expect(inert(screen.getByTestId('device-page-vacuum.locate'))).toBe(false)
  })

  it('a step sends the next value, and a choice the one pressed', async () => {
    open(waterHeater, { 'waterHeater.setTargetTemperature': {}, 'waterHeater.setOperationMode': {} })
    fireEvent.click(await screen.findByTestId('device-page-climate.target-up'))
    await waitFor(() => expect(sent('waterHeater.setTargetTemperature')).toEqual([{ deviceId: 9102, temperature: 56 }]))
    await waitFor(() => expect(inert(screen.getByRole('button', { name: 'Boost' }))).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Boost' }))
    await waitFor(() => expect(sent('waterHeater.setOperationMode')).toEqual([{ deviceId: 9102, mode: 'boost' }]))
  })

  it('asks before a command the model wants confirmed', async () => {
    const sample = modelOf(9121, 'button', 'Sample gate', ['mouse-pointer-click', 'primary'], 'idle', tx('Ready'), {
      rows: [{ id: 'button', icon: 'mouse-pointer-click', status: null, controls: [{ kind: 'action', action: heroAct('button.press', tx('Press'), 'mouse-pointer-click', 'button', 'press', { confirm: 'press' }) }] }],
    })
    open(sample, { 'button.press': {} })
    const press = await screen.findByTestId('device-page-button.press')
    fireEvent.click(press)
    fireEvent.click(await screen.findByText('Cancel'))
    await settle()
    expect(sent('button.press')).toEqual([])
    fireEvent.click(press)
    fireEvent.click(await screen.findByText('Run'))
    await waitFor(() => expect(sent('button.press')).toHaveLength(1))
  })

  it('an unknown power offers both ways and claims neither', async () => {
    open(unknownHeater)
    expect(await screen.findByTestId('device-page-own-power.on')).toBeTruthy()
    expect(screen.getByTestId('device-page-own-power.off')).toBeTruthy()
    expect(screen.queryByText('Off')).toBeNull()
  })

  it('an offline device keeps its controls in sight and inert', async () => {
    open({ ...vacuum, state: 'offline', title: tx('Offline') })
    expect(inert(await screen.findByTestId('device-page-vacuum.pause'))).toBe(true)
  })

  it('draws no control the hub gated for this person', async () => {
    open({ ...cover, gated: ['cover'] })
    expect(await screen.findByText('Open')).toBeTruthy()
    expect(screen.queryByTestId('device-page-cover.open')).toBeNull()
    expect(screen.queryByTestId('device-page-cover.position')).toBeNull()
  })

  it('a garage link asks here, and moves the door only after a yes', async () => {
    presentDeviceCard({ deviceId: cover.deviceId, deviceName: cover.name, deviceType: 'cover' })
    armDeviceCardConfirm(cover.deviceId, 'garage-open')
    open(cover, { 'cover.open': {} })
    expect(await screen.findByText('Open: Sample blind')).toBeTruthy()
    expect(sent('cover.open')).toEqual([])
    fireEvent.click(screen.getByText('Cancel'))
    await settle()
    expect(sent('cover.open')).toEqual([])
    act(() => armDeviceCardConfirm(cover.deviceId, 'garage-open'))
    expect(await screen.findByText('Open: Sample blind')).toBeTruthy()
    const buttons = screen.getAllByText('Open')
    fireEvent.click(buttons[buttons.length - 1]!)
    await waitFor(() => expect(sent('cover.open')).toEqual([{ deviceId: 9103 }]))
  })
})

describe('the pages it opens', () => {
  const POWER = { linked: true, switchName: 'Sample plug', switchOn: true, switchOnline: true, restartInProgress: false }

  it('power: names the switch, and both commands ask first', async () => {
    open(heater, { 'powerSource.getStatus': POWER, 'powerSource.powerOff': { accepted: true }, 'powerSource.forceRestart': { accepted: true } })
    fireEvent.click(await screen.findByTestId('device-page-open-power'))
    expect(await screen.findByText('Sample plug')).toBeTruthy()
    fireEvent.click(screen.getByTestId('device-power-restart'))
    fireEvent.click(await screen.findByText('Cancel'))
    await settle()
    fireEvent.click(screen.getByTestId('device-power-toggle'))
    fireEvent.click(await screen.findByText('Cancel'))
    await settle()
    expect(sent('powerSource.forceRestart')).toEqual([])
    expect(sent('powerSource.powerOff')).toEqual([])
    fireEvent.click(screen.getByTestId('device-subpage-back'))
    expect(await screen.findByTestId('device-page')).toBeTruthy()
  })

  const CONSUMABLES = { items: [{ key: 'anode', status: 'replace', resettable: true, lastResetAt: null, remaining: { kind: 'duration', value: 7200 } }] }

  it('consumables: marked as replaced by an administrator, after asking', async () => {
    open(waterHeater, { 'auth.me': ADMIN, 'consumables.getStatus': CONSUMABLES, 'consumables.reset': {} })
    fireEvent.click(await screen.findByTestId('device-page-open-consumables'))
    fireEvent.click(await screen.findByTestId('device-consumable-reset-anode'))
    expect(sent('consumables.reset')).toEqual([])
    const words = await screen.findAllByText('Mark as replaced')
    fireEvent.click(words[words.length - 1]!)
    await waitFor(() => expect(sent('consumables.reset')).toEqual([{ deviceId: 9102, key: 'anode' }]))
  })

  it('consumables: another person reads them and has no such button', async () => {
    open(waterHeater, { 'consumables.getStatus': CONSUMABLES })
    fireEvent.click(await screen.findByTestId('device-page-open-consumables'))
    expect(await screen.findByText(/2 h/)).toBeTruthy()
    expect(screen.queryByTestId('device-consumable-reset-anode')).toBeNull()
  })

  it('consumables: details that could not be read say so and can be asked for again', async () => {
    let up = false
    open(waterHeater, { 'consumables.getStatus': () => { if (!up) throw new Error('timeout'); return CONSUMABLES } })
    fireEvent.click(await screen.findByTestId('device-page-open-consumables'))
    const retry = await screen.findByTestId('device-consumables-retry')
    // What the page already knows stays.
    expect(screen.getByText('Anode')).toBeTruthy()
    up = true
    fireEvent.click(retry)
    expect(await screen.findByText(/2 h/)).toBeTruthy()
    expect(screen.queryByTestId('device-consumables-retry')).toBeNull()
  })

  it('a failed automation says why', async () => {
    open(failedAutomation)
    expect((await screen.findByTestId('device-page-problem')).textContent).toBe('The lamp did not answer · timeout')
  })

  it('the person\'s own value and controls have a row here, only where there is a list row to change', async () => {
    const asked = vi.fn()
    open(sensor, {}, asked)
    fireEvent.click(await screen.findByTestId('device-page-open-own-choice'))
    expect(asked).toHaveBeenCalledTimes(1)
    cleanup()
    open(sensor)
    await screen.findByTestId('device-page')
    expect(screen.queryByTestId('device-page-open-own-choice')).toBeNull()
  })
})
