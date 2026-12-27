/**
 * @vitest-environment jsdom
 *
 * What the pages of a workload, a gateway and a container send and open, and what the page of an energy system asks the hub
 * (planning#1422), against a stand-in hub.
 */
import { Linking } from 'react-native'
import type { HeroModel } from '@dominevo/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { statusSamples } from '../fixtures/kind-models.js'
import { CONTAINER_CHILDREN, deviceRow, energyStatus, GATEWAY_FACTS, GATEWAY_PAGE, HOST_CAN, hostStatus, linkedPump, notifierStatus, WORKLOAD_CAN, workloadStatus } from '../fixtures/status-answers.js'

vi.mock('react-native-webview', async () => {
  const { View } = await import('react-native')
  const ReactMod = await import('react')
  const WebView = () => ReactMod.createElement(View, { testID: 'card-webview' })
  return { __esModule: true, WebView, default: WebView }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

function sample(name: string): HeroModel {
  const model = statusSamples().get(name)
  if (model === undefined) throw new Error(`no sample ${name}`)
  return model
}
const idIn = (input: unknown, key = 'deviceId'): unknown => (typeof input === 'object' && input !== null ? Object.entries(input).find(([name]) => name === key)?.[1] : undefined)

function open(name: string, caps: readonly string[], hub: HubResponses, { isAdmin = true, others = [] }: { readonly isAdmin?: boolean; readonly others?: readonly HeroModel[] } = {}): void {
  const model = sample(name)
  const known = [model, ...others]
  mountScreen(React.createElement(DeviceDetailBody, { deviceId: model.deviceId, deviceName: model.name, onOwnChoice: () => undefined }), {
    hub: {
      'auth.me': { id: 'u2', username: 'tester', isAdmin },
      'deviceManager.listAll': known.map((m) => ({ id: m.deviceId, name: m.name, type: m.type, online: true, features: [] })),
      'deviceManager.getBindings': { entries: caps.map((capName) => ({ capName })) },
      'heroLayout.getHeroModel': (input: unknown) => known.find((m) => m.deviceId === idIn(input)) ?? null,
      ...hub,
    },
  })
}
const sent = (path: string): readonly unknown[] => hubCalls().filter((c) => c.path === path).map((c) => c.input)
const press = async (id: string): Promise<void> => void fireEvent.click(await screen.findByTestId(id))
const settle = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 30))))
const yes = async (label: string): Promise<void> => {
  const [button] = (await screen.findAllByRole('button', { name: label })).slice(-1)
  if (button === undefined) throw new Error(`no ${label}`)
  fireEvent.click(button)
}
const line = (group: string): string => screen.getByTestId(`device-page-group-${group}`).textContent ?? ''

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('a workload', () => {
  const hub = (part: object = {}): HubResponses => ({ 'workload.getStatus': { ...workloadStatus(Date.now()), ...part }, 'workload.getOptions': WORKLOAD_CAN, 'deviceManager.getDevice': deviceRow(9302, 'workload', 'Sample host'), 'workload.stop': {}, 'workload.restart': {}, 'workload.forceStop': {}, 'workload.pause': {}, 'workload.start': {} })

  it.each([['stop', 'Stop'], ['restart', 'Restart'], ['forceStop', 'Force stop']])('%s asks first, and goes once to this workload', async (method, label) => {
    open('workload', ['workload'], hub())
    await press(`device-page-workload.${method}`)
    expect(await screen.findByText(`${label}: Sample library`)).toBeTruthy()
    expect(sent(`workload.${method}`)).toEqual([])
    await yes(label)
    await waitFor(() => expect(sent(`workload.${method}`)).toEqual([{ deviceId: 9301 }]))
  })
  it('a pause goes at once', async () => {
    open('workload', ['workload'], hub())
    await press('device-page-workload.pause')
    await waitFor(() => expect(sent('workload.pause')).toEqual([{ deviceId: 9301 }]))
  })
  it('is sent once however often it is pressed, and nothing else goes meanwhile', async () => {
    let end = (): void => undefined
    open('workload', ['workload'], { ...hub(), 'workload.pause': () => new Promise((resolve) => (end = () => resolve({}))) })
    const button = await screen.findByTestId('device-page-workload.pause')
    fireEvent.click(button)
    fireEvent.click(button)
    await settle()
    expect(screen.getByTestId('device-page-workload.stop').getAttribute('aria-disabled')).toBe('true')
    end()
    await settle()
    expect(sent('workload.pause')).toHaveLength(1)
  })
  it('a refusal is said at its button', async () => {
    open('workload', ['workload'], { ...hub(), 'workload.pause': () => { throw new Error('the engine is busy') } })
    await press('device-page-workload.pause')
    expect((await screen.findByTestId('device-page-failed-workload.pause')).textContent).toBe('the engine is busy')
  })
  it('a person who is no administrator is not offered the forced stop', async () => {
    open('workload', ['workload'], hub(), { isAdmin: false })
    await screen.findByTestId('device-page-workload.stop')
    expect(screen.queryByTestId('device-page-workload.forceStop')).toBeNull()
  })
  it('opens the machine it runs on in its own place, commands that one, and goes back', async () => {
    open('workload', ['workload'], { ...hub(), 'workload.getStatus': (input: unknown) => (idIn(input) === 9302 ? hostStatus(Date.now()) : workloadStatus(Date.now())), 'workload.getOptions': (input: unknown) => (idIn(input) === 9302 ? HOST_CAN : WORKLOAD_CAN) }, { others: [sample('workloadHost')] })
    await press('device-page-open-host')
    await waitFor(() => expect(screen.getByTestId('device-page-headline').textContent).toContain('Online'))
    // The row in the list is the first device's.
    expect(screen.queryByTestId('device-page-open-own-choice')).toBeNull()
    await press('device-page-workload.stop')
    expect(await screen.findByText('Shut down: Sample host')).toBeTruthy()
    await yes('Shut down')
    await waitFor(() => expect(sent('workload.stop')).toEqual([{ deviceId: 9302 }]))
    await press('device-part-back')
    await waitFor(() => expect(screen.getByTestId('device-page-headline').textContent).toContain('Running'))
    expect(screen.getByTestId('device-page-open-own-choice')).toBeTruthy()
  })
})

describe('a gateway', () => {
  const hub: HubResponses = { 'deviceManager.getDevice': deviceRow(9311, 'gateway', 'Sample hub', { metadata: GATEWAY_FACTS }), 'deviceAdminLink.getAdminLink': GATEWAY_PAGE, 'reboot.reboot': { success: true } }
  const CAPS = ['reboot', 'device-admin-link']
  it('restarts after the question', async () => {
    open('gateway', CAPS, hub)
    await press('device-page-gateway.reboot')
    expect(await screen.findByText('Restart: Sample hub')).toBeTruthy()
    expect(sent('reboot.reboot')).toEqual([])
    await yes('Restart')
    await waitFor(() => expect(sent('reboot.reboot')).toEqual([{ deviceId: 9311 }]))
  })
  it('opens its own page outside the app', async () => {
    const opened = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
    open('gateway', CAPS, hub)
    await press('device-page-open-admin-page')
    expect(opened).toHaveBeenCalledWith('http://192.0.2.20/')
  })
  it('a person who is no administrator reads it, and the hub is not asked for its page', async () => {
    open('gateway', CAPS, hub, { isAdmin: false })
    await waitFor(() => expect(line('about')).toContain('Sample Hub 2'))
    await settle()
    expect(sent('deviceAdminLink.getAdminLink')).toEqual([])
    expect(screen.queryByTestId('device-page-gateway.reboot')).toBeNull()
  })
})

describe('a container', () => {
  const rows = CONTAINER_CHILDREN.map(({ battery: _battery, ...child }) => ({ ...child, features: [] }))
  const levels = (input: unknown): unknown => ({ 9323: { level: 14 }, 9324: { level: 71 } })[Number(idIn(input))] ?? null
  const hub: HubResponses = { 'deviceManager.getChildren': rows, 'deviceState.getCapSlice': levels, 'heroLayout.getRowModels': [] }

  it('has a section for each part, and asks for its own parts only', async () => {
    open('container', [], hub)
    await waitFor(() => expect(screen.getByTestId('device-page-headline').textContent).toContain('2 of 3 online'))
    expect(sent('deviceManager.getChildren')).toEqual([{ parentDeviceId: 9321 }])
    expect(line('parts')).toMatch(/Online2.*Offline1.*Low battery1/)
    expect(screen.getByTestId('device-page-part-9324').textContent).toMatch(/Sample window.*Offline.*Battery 71%/)
  })
  it('a battery that could not be read leaves the count unknown', async () => {
    open('container', [], { ...hub, 'deviceState.getCapSlice': () => { throw new Error('deadline') } })
    await waitFor(() => expect(line('parts')).toContain('Low battery—'))
  })
  it('says that its parts could not be read', async () => {
    open('container', [], { ...hub, 'deviceManager.getChildren': () => { throw new Error('deadline') } })
    expect((await screen.findByTestId('device-page-note')).textContent).toBe('Could not read the devices it is made of.')
    expect(screen.queryByTestId('device-page-group-parts')).toBeNull()
  })
  it('opens the part that is pressed, the web card where that is its look, and goes back', async () => {
    const part: HeroModel = { ...sample('events'), deviceId: 9323, name: 'Sample thermometer', type: 'camera' }
    open('container', [], hub, { others: [part] })
    await press('device-page-open-part-9323')
    expect(await screen.findByTestId('card-webview')).toBeTruthy()
    expect(sent('heroLayout.getHeroModel').map((i) => idIn(i))).toContain(9323)
    await press('device-part-back')
    expect(await screen.findByTestId('device-page-part-9323')).toBeTruthy()
  })
})

describe('an energy system', () => {
  const LINK = { status: 'loaded', links: [{ cap: 'energy-system', linkId: 'heat-pump', state: 'linked', source: { deviceId: 9333 } }] }
  const history = (input: unknown): unknown => ({ resolution: '5m', truncated: false, series: [{ scope: '', before: null, points: [{ t: 1, delta: String(idIn(input, 'key')).includes('thermal') ? 13.9 : 3.4 }] }] })
  const hub: HubResponses = { 'energySystem.getStatus': energyStatus(Date.now()), 'deviceManager.getDevice': deviceRow(9331, 'energy-system', 'Sample energy'), 'coreBlocks.getCapLinks': LINK, 'heatPumpStatus.getStatus': linkedPump.status, 'deviceHistory.query': history, 'deviceHistory.listSeries': [] }

  it('reads the heat pump it is linked to from that device', async () => {
    open('energy', ['energy-system'], hub)
    await waitFor(() => expect(line('heatPump')).toMatch(/3\.4 kWh.*4\.09.*4/))
    expect(sent('heatPumpStatus.getStatus')).toEqual([{ deviceId: 9333 }])
  })
  it('keeps its own heat pump where it is linked to none', async () => {
    open('energy', ['energy-system'], { ...hub, 'coreBlocks.getCapLinks': { status: 'loaded', links: [] } })
    await waitFor(() => expect(line('heatPump')).toContain('3.4 kWh'))
    expect(line('heatPump')).not.toContain('COP')
    expect(sent('heatPumpStatus.getStatus')).toEqual([])
  })
})

it('a notifier sends one test, with the words of the app', async () => {
  open('notifier', ['notifier'], { 'notifier.getStatus': notifierStatus(Date.now()), 'notifier.send': {} })
  await press('device-page-notifier.test')
  await waitFor(() => expect(sent('notifier.send')).toEqual([{ deviceId: 9342, title: 'Dominevo', body: 'Test notification from Dominevo.' }]))
})
