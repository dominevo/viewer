/**
 * @vitest-environment jsdom
 *
 * What the pages of a workload, a gateway and a container send and open, and what the page of an energy system asks the hub
 * (planning#1422), against a stand-in hub.
 */
import { Linking } from 'react-native'
import type { HeroModel } from '@dominevo/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import React from 'react'

import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { log } from '../../lib/logger.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { cameraSamples, statusSamples } from '../fixtures/kind-models.js'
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

let client: QueryClient | null = null
let show: (deviceId: number) => void = () => undefined
function Host({ deviceId, name }: { readonly deviceId: number; readonly name: string }): React.JSX.Element {
  const own = useQueryClient()
  const [shown, setShown] = React.useState(deviceId)
  React.useEffect(() => {
    client = own
    show = (next) => act(() => setShown(next))
  }, [own])
  return React.createElement(DeviceDetailBody, { deviceId: shown, deviceName: name, onOwnChoice: () => undefined })
}
/** What a state change of any device does (`use-live-invalidation.ts`). */
const stateChanged = (): Promise<void> => act(async () => void (await client?.invalidateQueries({ queryKey: ['v2', 'cap-status'] })))
/** Moves the clock on; the queries read it, no timer does. */
const later = (ms: number): void => {
  const at = Date.now() + ms
  vi.spyOn(Date, 'now').mockReturnValue(at)
}
const failing = (): never => { throw new Error('deadline') }

function open(name: string, caps: readonly string[], hub: HubResponses, { isAdmin = true, others = [] }: { readonly isAdmin?: boolean; readonly others?: readonly HeroModel[] } = {}): void {
  const model = sample(name)
  const known = [model, ...others]
  mountScreen(React.createElement(Host, { deviceId: model.deviceId, name: model.name }), {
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
  it.each([
    ['stopped meanwhile, so a restart would start it', { state: 'stopped' }, {}],
    ['no longer restarted by its provider', {}, { supportsRestart: false }],
  ])('a yes is not sent to one that is %s', async (_what, after, can) => {
    let changed = false
    open('workload', ['workload'], { ...hub(), 'workload.getStatus': () => ({ ...workloadStatus(Date.now()), ...(changed ? after : {}) }), 'workload.getOptions': () => ({ ...WORKLOAD_CAN, ...(changed ? can : {}) }) })
    await press('device-page-workload.restart')
    await screen.findByText('Restart: Sample library')
    changed = true
    await stateChanged()
    await settle()
    await yes('Restart')
    await settle()
    expect(sent('workload.restart')).toEqual([])
  })
  it('opens the first device again after another one took its place', async () => {
    open('workload', ['workload'], hub(), { others: [sample('workloadHost'), sample('gateway')] })
    await press('device-page-open-host')
    await screen.findByTestId('device-part-back')
    show(9311)
    await waitFor(() => expect(screen.queryByTestId('device-part-back')).toBeNull())
    show(9301)
    await screen.findByTestId('device-page-workload.pause')
    expect(screen.queryByTestId('device-part-back')).toBeNull()
  })
  it('never names a new machine by the name of the one before', async () => {
    let host = 9302
    open('workload', ['workload'], { ...hub(), 'workload.getStatus': () => ({ ...workloadStatus(Date.now()), hostDeviceId: host }), 'deviceManager.getDevice': (input: unknown) => (idIn(input) === 9302 ? deviceRow(9302, 'workload', 'Sample host') : failing()) })
    await waitFor(() => expect(screen.getByTestId('device-page-open-host').textContent).toContain('Sample host'))
    host = 9305
    await stateChanged()
    await waitFor(() => expect(sent('deviceManager.getDevice')).toContainEqual({ deviceId: 9305 }))
    await waitFor(() => expect(screen.getByTestId('device-page-open-host').textContent).not.toContain('Sample host'))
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
  it('says that its page could not be opened', async () => {
    vi.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no app'))
    open('gateway', CAPS, hub)
    await press('device-page-open-admin-page')
    expect((await screen.findByTestId('device-page-open-admin-page-error')).textContent).toBe('Could not open the page')
  })
  it('keeps the link to its page while that cannot be read again, and does not ask for it at each change', async () => {
    let link: () => unknown = () => GATEWAY_PAGE
    open('gateway', CAPS, { ...hub, 'deviceAdminLink.getAdminLink': () => link() })
    await screen.findByTestId('device-page-open-admin-page')
    link = failing
    await stateChanged()
    expect(sent('deviceAdminLink.getAdminLink')).toHaveLength(1)
    later(61_000)
    await stateChanged()
    await waitFor(() => expect(sent('deviceAdminLink.getAdminLink')).toHaveLength(2))
    await settle()
    expect(screen.getByTestId('device-page-open-admin-page')).toBeTruthy()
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
  it('a change of any device does not read every battery again, and a part that comes back is seen at once', async () => {
    let online = false
    open('container', [], { ...hub, 'deviceManager.getChildren': () => rows.map((r) => (r.id === 9324 ? { ...r, online } : r)) })
    await waitFor(() => expect(line('parts')).toContain('Low battery1'))
    const asked = sent('deviceState.getCapSlice').length
    online = true
    await stateChanged()
    await waitFor(() => expect(screen.getByTestId('device-page-headline').textContent).toContain('3 of 3 online'))
    expect(asked).toBe(3)
    expect(sent('deviceState.getCapSlice')).toHaveLength(3)
    later(61_000)
    await stateChanged()
    await waitFor(() => expect(sent('deviceState.getCapSlice')).toHaveLength(6))
  })
  it('a battery that cannot be read again keeps its last level', async () => {
    let level: (input: unknown) => unknown = levels
    open('container', [], { ...hub, 'deviceState.getCapSlice': (input: unknown) => level(input) })
    await waitFor(() => expect(line('parts')).toContain('Low battery1'))
    level = failing
    later(61_000)
    await stateChanged()
    await waitFor(() => expect(sent('deviceState.getCapSlice')).toHaveLength(6))
    await settle()
    expect(line('parts')).toContain('Low battery1')
  })
  it('a part is a full touch high', async () => {
    open('container', [], hub)
    const part = await screen.findByTestId('device-page-open-part-9323')
    expect(part.firstElementChild).toHaveProperty('style.minHeight', '44px')
  })
  it('says that its parts could not be read', async () => {
    open('container', [], { ...hub, 'deviceManager.getChildren': () => { throw new Error('deadline') } })
    expect((await screen.findByTestId('device-page-note')).textContent).toBe('Could not read the devices it is made of.')
    expect(screen.queryByTestId('device-page-group-parts')).toBeNull()
  })
  it('opens the part that is pressed, the web card where that is its look, and goes back', async () => {
    const part: HeroModel = { ...sample('events'), deviceId: 9323, name: 'Sample thermometer', type: 'a-kind-of-a-newer-hub' }
    open('container', [], hub, { others: [part] })
    await press('device-page-open-part-9323')
    expect(await screen.findByTestId('card-webview')).toBeTruthy()
    expect(sent('heroLayout.getHeroModel').map((i) => idIn(i))).toContain(9323)
    await press('device-part-back')
    expect(await screen.findByTestId('device-page-part-9323')).toBeTruthy()
  })
})

describe('a camera among the parts of a container', () => {
  const camera = cameraSamples().get('camera')
  if (camera === undefined) throw new Error('no sample')
  it.each([true, false])('opens as its own page in place, administrator: %s', async (isAdmin) => {
    const part: HeroModel = { ...camera, deviceId: 9323, name: 'Sample thermometer' }
    open('container', [], { 'deviceManager.getChildren': CONTAINER_CHILDREN }, { isAdmin, others: [part] })
    await press('device-page-open-part-9323')
    expect(await screen.findByTestId('device-page-open-camera')).toBeTruthy()
    expect(screen.queryByTestId('card-webview')).toBeNull()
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
  it('holds the totals of the day and the link through the changes of other devices, and the last good ones through a failure', async () => {
    let answer: (input: unknown) => unknown = history
    let links: () => unknown = () => LINK
    open('energy', ['energy-system'], { ...hub, 'deviceHistory.query': (input: unknown) => answer(input), 'coreBlocks.getCapLinks': () => links() })
    const asked = (): number => sent('deviceHistory.query').filter((i) => String(idIn(i, 'key')).startsWith('cap:heat-pump-status.energy')).length
    await waitFor(() => expect(line('heatPump')).toContain('4.09'))
    await stateChanged()
    await settle()
    expect([asked(), sent('coreBlocks.getCapLinks').length]).toEqual([2, 1])
    answer = failing
    links = failing
    later(61_000)
    await stateChanged()
    await waitFor(() => expect(asked()).toBe(4))
    await settle()
    expect(line('heatPump')).toMatch(/3\.4 kWh.*4\.09/)
  })
  it('never shows the totals of the day before', async () => {
    const noon = new Date().setHours(12, 0, 0, 0)
    vi.spyOn(Date, 'now').mockReturnValue(noon)
    let answer: (input: unknown) => unknown = history
    open('energy', ['energy-system'], { ...hub, 'deviceHistory.query': (input: unknown) => answer(input) })
    await waitFor(() => expect(line('heatPump')).toContain('4.09'))
    answer = failing
    later(86_400_000)
    await stateChanged()
    await waitFor(() => expect(line('heatPump')).not.toContain('4.09'))
    expect(line('heatPump')).not.toContain('3.4 kWh')
  })
  describe('its days', () => {
    const NOON = new Date(2027, 0, 14, 12).getTime()
    const MIDNIGHT = new Date(2027, 0, 14).getTime()
    const DAY_BEFORE = new Date(2027, 0, 13).getTime()
    const field = (input: unknown): string => String(idIn(input, 'key')).replace(/^cap:[^.]+\./, '')
    const series = ['solar.powerW', 'grid.powerW', 'storage.powerW', 'storage.stateOfChargePct', 'solar.energyKwh', 'grid.importKwh', 'grid.exportKwh', 'storage.chargedKwh', 'storage.dischargedKwh'].map((name) => ({ key: `cap:energy-system.${name}`, scope: '', kind: name.endsWith('Kwh') ? 'counter' : 'gauge', unit: name.endsWith('Kwh') ? 'kWh' : name.endsWith('Pct') ? '%' : 'W', displayName: name, source: 'cap', values: null, firstTs: 0, lastTs: NOON }))
    const GREW: Readonly<Record<string, number>> = { 'solar.energyKwh': 8, 'grid.importKwh': 2, 'grid.exportKwh': 1, 'storage.chargedKwh': 3, 'storage.dischargedKwh': 2, 'energy.electricalKwh': 1.5, 'energy.thermalKwh': 6 }
    const POWERS: Readonly<Record<string, number>> = { 'solar.powerW': 1200, 'grid.powerW': -400, 'storage.powerW': 700, 'storage.stateOfChargePct': 62 }
    const recorded = (input: unknown): unknown => {
      const name = field(input)
      const point = { t: Number(idIn(input, 'from')) + 3_600_000, samples: 1, mean: null, twMean: null, min: 0, max: 0, last: POWERS[name] ?? 50, delta: GREW[name] ?? null, state: null, states: null }
      return { resolution: 'raw', truncated: false, series: [{ scope: '', before: null, points: [point], derivedFrom: null }] }
    }
    const days: HubResponses = { ...hub, 'energySystem.getStatus': energyStatus(NOON), 'deviceHistory.listSeries': series, 'deviceHistory.query': recorded }
    const windows = (name: string): readonly unknown[] => sent('deviceHistory.query').filter((i) => field(i) === name).map((i) => idIn(i, 'from'))
    beforeEach(() => void vi.spyOn(Date, 'now').mockReturnValue(NOON))

    it('today has its power, the charge of the battery, and where the energy came from and went to', async () => {
      open('energy', ['energy-system'], days)
      await waitFor(() => expect(screen.getByTestId('device-page-energy-charge').textContent).toContain('62%'))
      await waitFor(() => expect(screen.getByTestId('device-page-energy-power').textContent).toContain('1,200'))
      await waitFor(() => expect(screen.getByTestId('device-page-energy-flow-grid').textContent).toMatch(/To the grid 11 h/))
      expect(screen.getByTestId('device-page-energy-flow-storage').textContent).toMatch(/To the battery 11 h/)
      expect(windows('solar.powerW')).toEqual([MIDNIGHT])
      expect(screen.queryByTestId('device-page-day')).toBeNull()
      expect(screen.getByTestId('device-page-energy-day-up').getAttribute('aria-disabled')).toBe('true')
    })
    it('the power of another branch is drawn when it is chosen', async () => {
      open('energy', ['energy-system'], days)
      const chips = await screen.findByTestId('device-page-energy-powers')
      fireEvent.click(within(chips).getByText('Battery'))
      await waitFor(() => expect(screen.getByTestId('device-page-energy-power').textContent).toContain('700'))
    })
    it('the day before has its own totals, balance and linked heat pump, and the way back to today', async () => {
      open('energy', ['energy-system'], days)
      await waitFor(() => expect(line('today')).toContain('12.4 kWh'))
      await press('device-page-energy-day-down')
      await waitFor(() => expect(line('today')).toMatch(/Produced8 kWh.*Consumed8 kWh.*Household6\.5 kWh.*Imported2 kWh.*Exported1 kWh.*Self-sufficiency75%/))
      expect(line('heatPump')).toMatch(/1\.5 kWh.*COP4/)
      expect(line('heatPump')).not.toMatch(/now|today/i)
      expect(line('storage')).toBe('BatteryCharged3 kWhDischarged2 kWh')
      expect(line('now')).toContain('3.24 kW')
      expect(windows('solar.energyKwh')).toEqual([DAY_BEFORE])
      expect(new Set(windows('solar.powerW'))).toEqual(new Set([MIDNIGHT, DAY_BEFORE]))
      await press('device-page-energy-day-up')
      await waitFor(() => expect(line('today')).toContain('12.4 kWh'))
    })
    it('a day that could not be read says so and can be asked again; one with nothing recorded says that', async () => {
      let answer: (input: unknown) => unknown = (input) => (field(input).endsWith('Kwh') && Number(idIn(input, 'from')) < MIDNIGHT ? failing() : recorded(input))
      open('energy', ['energy-system'], { ...days, 'deviceHistory.query': (input: unknown) => answer(input) })
      await press('device-page-energy-day-down')
      await screen.findByTestId('device-page-energy-day-failed')
      expect(screen.queryByTestId('device-page-group-today')).toBeNull()
      answer = () => ({ resolution: 'raw', truncated: false, series: [] })
      await press('device-page-energy-day-retry')
      expect(await screen.findByTestId('device-page-energy-day-empty')).toBeTruthy()
    })
    it('another day never shows the charts of the one before it while its own are read', async () => {
      const before = DAY_BEFORE - 86_400_000
      const never = new Promise<never>(() => undefined)
      open('energy', ['energy-system'], { ...days, 'deviceHistory.query': (input: unknown) => (Number(idIn(input, 'from')) <= before ? never : recorded(input)) })
      await press('device-page-energy-day-down')
      await screen.findByTestId('device-page-energy-charge-plot')
      await waitFor(() => expect(screen.getByTestId('device-page-energy-flow-grid').textContent).toContain('To the grid'))
      await waitFor(() => expect(windows('solar.powerW')).toContain(DAY_BEFORE))
      await screen.findByTestId('device-page-energy-power-plot')
      await press('device-page-energy-day-down')
      await waitFor(() => expect(windows('solar.powerW')).toContain(before))
      await settle()
      for (const chart of ['power', 'charge', 'flow-grid', 'flow-storage']) expect([chart, screen.queryByTestId(`device-page-energy-${chart}-plot`)]).toEqual([chart, null])
      expect(screen.getByTestId('device-page-energy-flow-grid').textContent).not.toContain('To the grid')
    })
    it('the charts of a past day have no value of now in their names', async () => {
      open('energy', ['energy-system'], days)
      await waitFor(() => expect(screen.getByTestId('device-page-energy-power').textContent).toContain('Solar · 1,200'))
      await press('device-page-energy-day-down')
      await waitFor(() => expect(windows('solar.powerW')).toContain(DAY_BEFORE))
      const plot = await screen.findByTestId('device-page-energy-power-plot')
      expect(screen.getByTestId('device-page-energy-power').textContent).toContain('Solar')
      expect(screen.getByTestId('device-page-energy-power').textContent).not.toContain('1,200 W')
      expect(plot.getAttribute('aria-label')).toBe('Solar')
      expect(screen.getByTestId('device-page-energy-charge').textContent).not.toContain('62%')
    })
    it.each([
      ['refused', () => { throw Object.assign(new Error('FORBIDDEN'), { data: { code: 'FORBIDDEN' } }) }],
      ['not read', failing],
    ])('a linked heat pump whose past is %s is a dash, and the day stays', async (_what, fails) => {
      const warned = vi.spyOn(log, 'warn')
      open('energy', ['energy-system'], { ...days, 'deviceHistory.query': (input: unknown) => (idIn(input) === 9333 ? fails() : recorded(input)) })
      await press('device-page-energy-day-down')
      await waitFor(() => expect(line('today')).toMatch(/Produced8 kWh.*Imported2 kWh/))
      expect(line('heatPump')).toMatch(/Used—.*COP—/)
      expect(screen.queryByTestId('device-page-energy-day-failed')).toBeNull()
      expect(warned.mock.calls.filter(([, message]) => message === 'the day of the linked heat pump could not be read').map(([, , data]) => data)).toEqual([expect.objectContaining({ tags: { deviceId: 9333 } })])
    })
    it('a list of values that could not be read says so, and has the days once it is read', async () => {
      let list: () => unknown = failing
      open('energy', ['energy-system'], { ...days, 'deviceHistory.listSeries': () => list() })
      await waitFor(() => expect(line('today')).toContain('12.4 kWh'))
      expect((await screen.findByTestId('device-page-energy-list-failed')).textContent).toContain('The recorded values could not be read')
      expect(screen.queryByTestId('device-page-energy-day-down')).toBeNull()
      list = () => series
      await press('device-page-energy-list-retry')
      expect(await screen.findByTestId('device-page-energy-day-down')).toBeTruthy()
      expect(screen.queryByTestId('device-page-energy-list-failed')).toBeNull()
    })
    it('goes back no further than the oldest day it recorded', async () => {
      const oldest = DAY_BEFORE + 3 * 3_600_000
      // What is not of the energy system does not make its past longer.
      const other = { ...series[0], key: 'cap:network-link.rssi', firstTs: 0 }
      open('energy', ['energy-system'], { ...days, 'deviceHistory.listSeries': [other, ...series.map((one, i) => ({ ...one, firstTs: i === 1 ? oldest : NOON }))] })
      const inert = (way: string): string | null => screen.getByTestId(`device-page-energy-day-${way}`).getAttribute('aria-disabled')
      await screen.findByTestId('device-page-energy-day-down')
      expect(inert('down')).not.toBe('true')
      await press('device-page-energy-day-down')
      await waitFor(() => expect(inert('up')).not.toBe('true'))
      expect(inert('down')).toBe('true')
    })
    it('a person who may not read its past has today, and no way to another day', async () => {
      open('energy', ['energy-system'], { ...days, 'deviceHistory.listSeries': () => { throw Object.assign(new Error('FORBIDDEN'), { data: { code: 'FORBIDDEN' } }) } }, { isAdmin: false })
      await waitFor(() => expect(line('today')).toContain('12.4 kWh'))
      await settle()
      expect(screen.queryByTestId('device-page-energy-day-down')).toBeNull()
      expect(screen.queryByTestId('device-page-energy-list-failed')).toBeNull()
    })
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
