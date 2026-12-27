/**
 * @vitest-environment jsdom
 *
 * An alarm panel on the app's own page (planning#1422): what it draws from the hub's own samples, and what it sends.
 */
import type { HeroModel } from '@dominevo/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { armDeviceCardConfirm, dropDeviceCard, presentDeviceCard } from '../../device-embed/device-card-session.js'
import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { emitAppState } from '../../testing/app-state-control.js'
import { mountScreen } from '../../testing/mount.js'
import { kindSample, type KindSample } from '../fixtures/kind-models.js'
import { nativePageCovers } from '../native-page.js'
import { withPageParts } from '../page-compose.js'
import { pageView, type PageView } from '../page-model.js'

vi.mock('react-native-webview', async () => {
  const { View } = await import('react-native')
  const ReactMod = await import('react')
  const WebView = () => ReactMod.createElement(View, { testID: 'card-webview' })
  return { __esModule: true, WebView, default: WebView }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

let verdict: 'pending' | null = null
vi.mock('../../data/use-me.js', async (original) => {
  const real = await original<typeof import('../../data/use-me.js')>()
  return { ...real, useAdminVerdict: () => { const asked = real.useAdminVerdict(); return verdict ?? asked } }
})

const word = (key: string): string => key
const view = (name: KindSample): PageView => pageView(withPageParts(kindSample(name), word), 'en', word)

const CODE = '4821'
let show: (active: boolean) => void = () => undefined
let rerender: (next: typeof verdict) => void = () => undefined
function Host({ model }: { readonly model: HeroModel }): React.ReactElement {
  const [active, setActive] = React.useState(true)
  const [, setTurn] = React.useState(0)
  show = (next) => act(() => setActive(next))
  rerender = (next) => act(() => { verdict = next; setTurn((turn) => turn + 1) })
  return React.createElement(DeviceDetailBody, { deviceId: model.deviceId, deviceName: model.name, active })
}
function open(name: KindSample, hub: HubResponses = {}): void {
  const model = kindSample(name)
  const slice = { state: 'disarmed', availableModes: ['home', 'away'], codeRequired: false, lastChangedAt: 1 }
  mountScreen(React.createElement(Host, { model }), {
    hub: {
      'auth.me': { id: 'u2', username: 'guest', isAdmin: false },
      'deviceManager.listAll': [{ id: model.deviceId, name: model.name, type: model.type, online: true, features: [] }],
      'heroLayout.getHeroModel': model,
      'alarmPanel.getStatus': slice,
      'alarmPanel.arm': null,
      'alarmPanel.disarm': null,
      ...hub,
    },
  })
}
const sent = (method: 'arm' | 'disarm'): readonly unknown[] => hubCalls().filter((c) => c.path === `alarmPanel.${method}`).map((c) => c.input)
const at = (id: string): HTMLElement => screen.getByTestId(`device-page-${id}`)
const press = async (id: string): Promise<void> => {
  await waitFor(() => expect(at(id).getAttribute('aria-disabled')).not.toBe('true'))
  fireEvent.click(at(id))
}
const type = async (code: string): Promise<void> => void fireEvent.change(await screen.findByTestId('device-page-alarm-code'), { target: { value: code } })
const settle = (): Promise<void> => act(async () => new Promise((done) => setTimeout(done, 50)))

afterEach(() => {
  cleanup()
  verdict = null
  dropDeviceCard()
  vi.restoreAllMocks()
})

describe('the page of an alarm panel', () => {
  it('keeps the web card with a hub that does not send the part, or sends it broken', () => {
    expect(nativePageCovers(kindSample('alarm'))).toBe(true)
    for (const page of [undefined, { alarm: {} }, { alarm: { activity: 'asleep' } }]) {
      const older: HeroModel = Object.assign({}, kindSample('alarm'), { page })
      expect(nativePageCovers(older)).toBe(false)
    }
  })

  it('says the state once, since when, and has every mode with the current one marked', () => {
    const page = view('alarm')
    expect(page).toMatchObject({ headline: 'Disarmed', headlineSince: { kind: 'changed' }, values: [], actions: [] })
    expect(page.alarm?.modes.map((mode) => [mode.label.en, mode.current])).toEqual([['Disarmed', true], ['Home', false], ['Away', false], ['Night', false], ['Vacation', false], ['Custom', false]])
    expect(view('alarmArmed').alarm?.modes.filter((mode) => mode.current).map((mode) => mode.label.en)).toEqual(['Away'])
  })

  it('a panel that has not reported marks no mode and is not disarmed', () => {
    const page = view('alarmUnknown')
    expect(page.headline).toBe('—')
    expect(page.alarm?.modes.some((mode) => mode.current)).toBe(false)
  })

  it('a person who may only look gets the state and no mode', () => {
    expect(view('alarmGated')).toMatchObject({ headline: 'Armed home', alarm: null })
  })
})

describe('commands of an alarm panel', () => {
  it('arms at once where no code is needed', async () => {
    open('alarm')
    await press('alarm.arm.home')
    await waitFor(() => expect(sent('arm')).toEqual([{ deviceId: 9240, mode: 'home' }]))
  })

  it('the current mode takes no press, and no other mode does while it is arming', async () => {
    open('alarm')
    await waitFor(() => expect(at('alarm.arm.home').getAttribute('aria-disabled')).not.toBe('true'))
    expect(at('alarm.disarm').getAttribute('aria-disabled')).toBe('true')
    cleanup()
    open('alarmArming')
    await screen.findByTestId('device-page-alarm.disarm')
    await settle()
    for (const id of ['alarm.arm.home', 'alarm.arm.away']) expect(at(id).getAttribute('aria-disabled')).toBe('true')
  })

  it('a panel on its way to armed can still be stopped, and asks first', async () => {
    open('alarmArming')
    await press('alarm.disarm')
    await screen.findByText('Disarm: Sample alarm')
    fireEvent.click(screen.getByText('Run'))
    await waitFor(() => expect(sent('disarm')).toEqual([{ deviceId: 9242 }]))
  })

  it('a page still reading disarmed offers disarm when the panel answers armed', async () => {
    open('alarm', { 'alarmPanel.getStatus': { state: 'armed_away', availableModes: ['home', 'away'], codeRequired: false, lastChangedAt: 2 } })
    await waitFor(() => expect(at('alarm.disarm').getAttribute('aria-disabled')).not.toBe('true'))
  })

  it('leaves the state to the headline when the second read fails', async () => {
    open('alarmArmed', { 'alarmPanel.getStatus': () => { throw new Error('no answer') } })
    await screen.findByTestId('device-page-alarm')
    await settle()
    expect(screen.queryByText('Panel state unknown')).toBeNull()
  })

  it('disarming asks first, and a no sends nothing', async () => {
    open('alarmArmed')
    await press('alarm.disarm')
    await screen.findByText('Disarm: Sample alarm')
    fireEvent.click(screen.getByText('Cancel'))
    await waitFor(() => expect(screen.queryByText('Disarm: Sample alarm')).toBeNull())
    expect(sent('disarm')).toEqual([])
    await press('alarm.disarm')
    await screen.findByText('Disarm: Sample alarm')
    fireEvent.click(screen.getByText('Run'))
    await waitFor(() => expect(sent('disarm')).toEqual([{ deviceId: 9241 }]))
  })

  it('a panel with a code sends nothing without it, for arming too', async () => {
    open('alarmCode')
    await press('alarm.arm.away')
    await screen.findByTestId('device-page-alarm-code')
    expect(at('alarm-submit').getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(at('alarm-submit'))
    expect(sent('arm')).toEqual([])
    await type(CODE)
    await press('alarm-submit')
    await waitFor(() => expect(sent('arm')).toEqual([{ deviceId: 9244, mode: 'away', code: CODE }]))
    // Used once: the field is gone, and empty the next time.
    expect(screen.queryByTestId('device-page-alarm-code')).toBeNull()
  })

  it('a panel that has not said whether it wants a code is asked for one', async () => {
    open('alarmUnknown')
    await press('alarm.disarm')
    await screen.findByTestId('device-page-alarm-code')
    expect(sent('disarm')).toEqual([])
  })

  it('the code is hidden, is not offered to a password store, and is gone after a cancel and after leaving', async () => {
    open('alarmArmedCode')
    await press('alarm.disarm')
    await type(CODE)
    expect(at('alarm-code').getAttribute('type')).toBe('password')
    expect(at('alarm-code').getAttribute('autocomplete')).toBe('off')
    await press('alarm-cancel')
    await press('alarm.disarm')
    expect(await screen.findByTestId('device-page-alarm-code')).toHaveProperty('value', '')
    await type(CODE)
    show(false)
    await settle()
    show(true)
    await waitFor(() => expect(screen.queryByTestId('device-page-alarm-code')).toBeNull())
    expect(sent('disarm')).toEqual([])
  })

  it('the code is gone when the app goes to the background', async () => {
    open('alarmArmedCode')
    await press('alarm.disarm')
    await type(CODE)
    act(() => emitAppState('background'))
    expect(screen.queryByTestId('device-page-alarm-code')).toBeNull()
    act(() => emitAppState('active'))
    await press('alarm.disarm')
    expect(await screen.findByTestId('device-page-alarm-code')).toHaveProperty('value', '')
    expect(sent('disarm')).toEqual([])
  })

  it('an arm that cannot go yet says so and keeps the code', async () => {
    open('alarmCode')
    await press('alarm.arm.away')
    await type(CODE)
    // Who this person is is asked again: which way an arm goes is not known.
    rerender('pending')
    fireEvent.click(at('alarm-submit'))
    expect((await screen.findByTestId('device-page-alarm-notice')).textContent).toContain('Not sent')
    expect(at('alarm-code')).toHaveProperty('value', CODE)
    expect(sent('arm')).toEqual([])
    rerender(null)
    fireEvent.click(at('alarm-submit'))
    await waitFor(() => expect(sent('arm')).toEqual([{ deviceId: kindSample('alarmCode').deviceId, mode: 'away', code: CODE }]))
    expect(screen.queryByTestId('device-page-alarm-code')).toBeNull()
    expect(screen.queryByTestId('device-page-alarm-notice')).toBeNull()
  })

  it('the code reaches the command and nothing else: no log, no storage', async () => {
    const lines: unknown[] = []
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void lines.push(args))
    open('alarmArmedCode', { 'alarmPanel.disarm': () => { throw new Error('Wrong code') } })
    await press('alarm.disarm')
    await type(CODE)
    await press('alarm-submit')
    expect((await screen.findByRole('alert')).textContent).toContain('Wrong code')
    expect(sent('disarm')).toEqual([{ deviceId: 9245, code: CODE }])
    expect(JSON.stringify(lines)).not.toContain(CODE)
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(CODE)
    expect(document.body.innerHTML).not.toContain(CODE)
    expect(window.location.href).not.toContain(CODE)
  })

  it('a link that asks to disarm asks the person, and sends nothing itself', async () => {
    open('alarmArmed')
    await screen.findByTestId('device-page-alarm')
    act(() => {
      presentDeviceCard({ deviceId: 9241, deviceName: 'Sample alarm', deviceType: 'alarm-panel' })
      armDeviceCardConfirm(9241, 'disarm')
    })
    await screen.findByText('Disarm: Sample alarm')
    expect(sent('disarm')).toEqual([])
  })

  it('a link that asks to disarm a panel that cannot be reached says why nothing happened', async () => {
    open('alarmOffline')
    await screen.findByTestId('device-page-alarm')
    act(() => {
      presentDeviceCard({ deviceId: 9247, deviceName: 'Sample alarm', deviceType: 'alarm-panel' })
      armDeviceCardConfirm(9247, 'disarm')
    })
    expect((await screen.findByTestId('device-page-alarm-notice')).textContent).toContain('cannot be reached')
    expect(sent('disarm')).toEqual([])
  })

  it('the hub\'s own panel says what is open, and arming anyway asks first', async () => {
    const custom: unknown[] = []
    const blocking = [{ deviceId: 42, name: 'Porch', state: 'open' }]
    open('alarm', {
      'auth.me': { id: 'u1', username: 'operator', isAdmin: true },
      'addons.custom': (input?: unknown): unknown => {
        const [action, args] = [Reflect.get(Object(input), 'action'), Reflect.get(Object(input), 'input')]
        if (action === 'nc.getAlarmStatus') return { deviceId: 9240, live: null }
        custom.push([action, args])
        return action === 'nc.armAlarm' ? { outcome: 'refused', refusalId: 'refusal-1', blocking } : { outcome: 'armed', excluded: blocking }
      },
    })
    await press('alarm.arm.away')
    await screen.findByText('Not armed — open: Porch (open)')
    fireEvent.click(screen.getByText('Arm anyway'))
    await screen.findByText('Arm anyway: Sample alarm')
    expect(custom).toHaveLength(1)
    fireEvent.click(screen.getByText('Run'))
    await waitFor(() => expect(custom[1]).toEqual(['nc.armAlarmAnyway', { refusalId: 'refusal-1' }]))
  })
})
