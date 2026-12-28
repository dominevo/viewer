/**
 * What the pages of a workload, a gateway, a container, an energy system, a weather source and a notifier say (planning#1422). Pure: no hub, no screen.
 */
import { deriveWorkloadControls, type HeroModel } from '@dominevo/types'
import { describe, expect, it } from 'vitest'

import { modelOf, row, tx } from '../fixtures/device-models.js'
import { CONTAINER_CHILDREN, deviceRow, energyStatus, GATEWAY_FACTS, GATEWAY_PAGE, HOST_CAN, hostStatus, linkedPump, notifierStatus, weatherStatus, WORKLOAD_CAN, workloadStatus } from '../fixtures/status-answers.js'
import { CONTAINER_PARTS, DEVICE_ROW, GATEWAY_LINK, HEAT_PUMP, WORKLOAD_HOST, WORKLOAD_OPTIONS } from '../kind-reads.js'
import type { StatusAnswer } from '../kind-status.js'
import { kindView, type KindContext, type KindView } from '../kind-view.js'
import { nativePageCovers } from '../native-page.js'
import { declares, takes, type WorkloadCommand } from '../workload-view.js'

const NOW = 1_800_000_000_000
const context: KindContext = { word: (key, values) => [key.replace('v2.devicePage.', ''), ...Object.values(values ?? {})].join(' '), language: 'en', units: { system: 'metric', temperature: 'celsius' }, now: NOW, mayCommand: true, admin: true }
const model = (type: string, part: Partial<HeroModel> = {}): HeroModel => modelOf(1, type, 'Sample', ['power', 'muted'], 'unknown', tx('Hub title'), part)
type Methods = Readonly<Record<string, readonly string[] | null>>
const answer = (status: StatusAnswer['status'], methods: Methods = {}): StatusAnswer => ({ status, methods: new Map([...Object.keys(status).map((cap): [string, null] => [cap, null]), ...Object.entries(methods)]) })
function view(type: string, read: StatusAnswer | null | undefined, more: Partial<KindContext> = {}, part: Partial<HeroModel> = {}): KindView {
  const shown = kindView(model(type, part), read, { ...context, ...more })
  if (shown === null) throw new Error('no view')
  return shown
}
const lines = (shown: KindView): Readonly<Record<string, string | null>> => Object.fromEntries(shown.groups.flatMap((g) => g.rows.map((r) => [r.key, r.value])))
const buttons = (shown: KindView): readonly string[] => shown.model.rows.flatMap((r) => r.controls.flatMap((c) => (c.kind === 'action' ? [`${c.action.id}=${c.action.label.en}`] : [])))
const groups = (shown: KindView): readonly string[] => shown.groups.map((g) => g.key)

describe('all four', () => {
  it.each(['workload', 'gateway', 'container', 'energy-system'])('a %s that could not be read says so and claims nothing', (type) => {
    const shown = view(type, null)
    expect([shown.headline, shown.groups, shown.links, shown.parts, shown.model.rows]).toEqual(['', [], [], [], []])
    expect(shown.note).toBe('status.unread')
    expect(view(type, undefined).note).toBeNull()
  })
  it.each(['workload', 'gateway', 'container', 'energy-system'])('a %s keeps what the hub\'s model carries besides, and the web card where it cannot be drawn', (type) => {
    const known = model(type, { rows: [row('channel', 'bell', [])] })
    expect(nativePageCovers(known)).toBe(true)
    expect(kindView(known, null, context)?.model.rows).toHaveLength(1)
    expect(nativePageCovers(model(type, { rows: [row('where', 'bell', [])] }))).toBe(false)
  })
  it('fills the start of a stopped one, never in the danger of a crash', () => {
    const start = (state: string): string | undefined => {
      const [control] = view('workload', answer({ workload: { ...workloadStatus(NOW), state }, [WORKLOAD_OPTIONS]: WORKLOAD_CAN })).model.rows[0]?.controls ?? []
      return control?.kind === 'action' ? `${control.action.id} ${control.action.emphasis}` : undefined
    }
    expect([start('stopped'), start('crashed')]).toEqual(['workload.start primary', 'workload.start normal'])
  })
  it('draws each with its own icon, unless the hub has one', () => {
    expect(view('gateway', null).model.look.icon).toBe('router')
    expect(view('workload', null, {}, { role: 'host' }).model.look.icon).toBe('server')
    expect(view('gateway', null, {}, { look: { ...model('gateway').look, icon: 'triangle-alert' } }).model.look.icon).toBe('triangle-alert')
  })
})

describe('a workload', () => {
  const HOST = deviceRow(9302, 'workload', 'Sample host')
  const read = (part: object = {}, can: object | null = WORKLOAD_CAN, methods: Methods = {}): StatusAnswer => answer({ workload: { ...workloadStatus(NOW), ...part }, [WORKLOAD_OPTIONS]: can, [WORKLOAD_HOST]: HOST }, methods)

  it('takes exactly the commands the hub says, in every state', () => {
    const states = ['running', 'paused', 'stopped', 'starting', 'stopping', 'crashed', null] as const
    const all: readonly WorkloadCommand[] = ['start', 'stop', 'restart', 'pause', 'resume', 'forceStop']
    const some = [WORKLOAD_CAN, HOST_CAN, ...Object.keys(WORKLOAD_CAN).map((key) => ({ ...WORKLOAD_CAN, [key]: false }))]
    for (const can of some) {
      for (const state of states) {
        const hub = deriveWorkloadControls(can, state).controls.map((c) => [c.action, c.enabled])
        expect(all.filter((c) => declares(c, can)).map((c) => [c, takes(c, state)])).toEqual(hub)
      }
    }
  })
  it.each([
    ['running', ['stop', 'restart', 'pause', 'forceStop'], []],
    ['paused', ['stop', 'restart', 'resume', 'forceStop'], []],
    ['stopped', ['start', 'restart', 'pause', 'forceStop'], ['restart', 'pause', 'forceStop']],
    ['crashed', ['start', 'restart', 'pause', 'forceStop'], ['restart', 'pause', 'forceStop']],
    ['stopping', ['stop', 'restart', 'pause', 'forceStop'], ['stop', 'restart', 'pause']],
    [null, ['start', 'stop', 'restart', 'pause', 'forceStop'], ['pause']],
  ])('%s offers what its web card offers', (state, offered, held) => {
    const shown = view('workload', read({ state }))
    expect(buttons(shown).map((b) => b.split('=')[0])).toEqual(offered.map((c) => `workload.${c}`))
    expect([...shown.held]).toEqual(held.map((c) => `workload.${c}`))
  })
  it('offers only what the provider declares and implements, and what the person may do', () => {
    expect(buttons(view('workload', read({}, HOST_CAN))).map((b) => b.split('=')[0])).toEqual(['workload.stop', 'workload.restart'])
    expect(buttons(view('workload', read({}, WORKLOAD_CAN, { workload: ['stop'] })))).toEqual(['workload.stop=Stop'])
    expect(buttons(view('workload', read(), { admin: false }))).not.toContain('workload.forceStop=Force stop')
    expect(buttons(view('workload', read(), { mayCommand: false }))).toEqual([])
  })
  it('says that what it can do is not known, instead of offering nothing in silence', () => {
    const shown = view('workload', read({}, null))
    expect([buttons(shown), shown.note]).toEqual([[], 'status.unread'])
    expect(lines(shown)).toMatchObject({ cpu: '23%' })
  })
  it('says its state in the hub\'s words, and a machine in its own', () => {
    expect(view('workload', read()).headline).toBe('Running')
    expect(view('workload', read(), { language: 'it' }).headline).toBe('In esecuzione')
    expect(view('workload', read({ state: null })).headline).toBe('workload.unknown')
    const host = view('workload', read(hostStatus(NOW), HOST_CAN), {}, { role: 'host' })
    expect([host.headline, buttons(host)]).toEqual(['workload.online', ['workload.stop=workload.powerOff', 'workload.restart=workload.reboot']])
    expect(view('workload', read({ state: 'crashed' }), {}, { role: 'host' }).headline).toBe('workload.down')
  })
  it('says since when, only for a moment that can be one', () => {
    expect(view('workload', read()).since).toEqual({ at: NOW - 76 * 3_600_000, kind: 'changed' })
    for (const since of [null, 0, NOW + 60_000]) expect(view('workload', read({ since })).since).toBeNull()
  })
  it('has every reading of the web card, and leaves out what is not reported', () => {
    const own = lines(view('workload', read()))
    expect(own).toMatchObject({ cpu: '23%', memory: '38% · 1.5 GB / 4.0 GB', received: '1.84 Mbit/s', sent: '96 kbit/s', image: 'sample/library:2.4', version: '2.4.1', autostart: '', update: '', 'port-0': '18096', 'port-1': '', 'address-0': '' })
    expect(Object.keys(own)).not.toContain('disk')
    expect(lines(view('workload', read(hostStatus(NOW), HOST_CAN)))).toMatchObject({ disk: '31% · 310 GB / 1000 GB', temperature: '52.0°C', load: '1.27', vcpus: '16', os: 'Sample OS 12' })
  })
  it('writes its numbers as the language does, with no space before the degree sign', () => {
    expect(lines(view('workload', read(), { language: 'it-IT' }))).toMatchObject({ memory: '38% · 1,5 GB / 4,0 GB', received: '1,84 Mbit/s' })
    expect(lines(view('workload', read(hostStatus(NOW), HOST_CAN), { language: 'it-IT' }))).toMatchObject({ temperature: '52,0°C', disk: '31% · 310 GB / 1000 GB' })
  })
  it('a processor or a memory that is not reported is a dash, and a real zero is zero', () => {
    const none = { ...workloadStatus(NOW).resources, cpuPercent: null, memoryUsedBytes: null, memoryLimitBytes: null }
    expect(lines(view('workload', read({ resources: none })))).toMatchObject({ cpu: null, memory: null })
    expect(lines(view('workload', read({ resources: { ...none, cpuPercent: 0, memoryPercent: 0, netRxKbps: 0 } })))).toMatchObject({ cpu: '0%', memory: '0%', received: '0 kbit/s' })
    expect(lines(view('workload', read({ resources: { ...none, memoryUsedBytes: 1024 ** 3 } })))).toMatchObject({ memory: '1.0 GB' })
  })
  it('draws only the sections the provider has', () => {
    expect(groups(view('workload', read({}, { ...WORKLOAD_CAN, hasResources: false, hasPorts: false, hasAddresses: false })))).toEqual(['about'])
  })
  it('opens the machine it runs on, named or not', () => {
    expect(view('workload', read()).links).toEqual([{ key: 'host', label: 'workload.host', value: 'Sample host', to: { kind: 'device', deviceId: 9302, name: 'Sample host' } }])
    expect(view('workload', answer({ workload: workloadStatus(NOW), [WORKLOAD_OPTIONS]: WORKLOAD_CAN, [WORKLOAD_HOST]: null })).links[0]?.value).toBeNull()
    expect(view('workload', read({ hostDeviceId: null })).links).toEqual([])
  })
})

describe('a gateway', () => {
  const read = (device: object = {}, link: object | null = GATEWAY_PAGE, methods: Methods = { reboot: null }): StatusAnswer => answer({ [DEVICE_ROW]: deviceRow(1, 'gateway', 'Sample hub', { metadata: GATEWAY_FACTS, ...device }), [GATEWAY_LINK]: { link } }, methods)
  it('says whether it is reached, and what it knows of itself', () => {
    const shown = view('gateway', read())
    expect([shown.headline, shown.model.look.tone]).toEqual(['gateway.connected', 'primary'])
    expect(lines(shown)).toEqual({ model: 'Sample Hub 2', firmware: '3.1.8', address: '192.0.2.20' })
    expect(view('gateway', read({ online: false })).headline).toBe('gateway.unreachable')
    expect(view('gateway', read({ online: null })).headline).toBe('gateway.unknown')
    expect(view('gateway', read({ metadata: { model: '', firmware: 3 } })).groups).toEqual([])
  })
  it('restarts for an administrator, where it can', () => {
    expect(buttons(view('gateway', read()))).toEqual(['gateway.reboot=gateway.restart'])
    for (const shown of [view('gateway', read(), { admin: false }), view('gateway', read(), { mayCommand: false }), view('gateway', read({}, null, {}))]) expect(buttons(shown)).toEqual([])
  })
  it('opens its own page: a web page, while the device that serves it is reached', () => {
    expect(view('gateway', read()).links).toEqual([{ key: 'admin-page', label: 'Sample Hub page', value: null, to: { kind: 'url', url: 'http://192.0.2.20/' } }])
    expect(view('gateway', read({ online: false })).links).toEqual([])
    expect(view('gateway', read({ online: false }, { ...GATEWAY_PAGE, target: 'service' })).links).toHaveLength(1)
    expect(view('gateway', read({}, { ...GATEWAY_PAGE, url: 'javascript:alert(1)' })).links).toEqual([])
    expect(view('gateway', read(), { admin: false }).links).toEqual([])
    expect(view('gateway', read({}, null)).links).toEqual([])
  })
})

describe('a container', () => {
  const read = (parts: unknown): StatusAnswer => answer({ [CONTAINER_PARTS]: parts })
  it('counts its parts, and has them in the hub\'s order', () => {
    const shown = view('container', read(CONTAINER_CHILDREN))
    expect([shown.headline, shown.model.look.tone]).toEqual(['container.summary 2 3', 'warning'])
    expect(lines(shown)).toEqual({ online: '2', offline: '1', lowBattery: '1' })
    expect(shown.parts.map((p) => p.id)).toEqual([9322, 9323, 9324])
    expect(shown.model.rows).toEqual([])
  })
  it('a level that is not known leaves the low batteries unknown, not none', () => {
    expect(lines(view('container', read(CONTAINER_CHILDREN.map((c) => (c.id === 9322 ? { ...c, battery: null } : c))))).lowBattery).toBeNull()
    expect(lines(view('container', read(CONTAINER_CHILDREN.map((c) => ({ ...c, battery: 20 }))))).lowBattery).toBe('0')
  })
  it('one with no part is not one that could not be read', () => {
    expect([view('container', read([])).headline, view('container', read([])).note]).toEqual(['container.summary 0 0', null])
    expect([view('container', read(null)).groups, view('container', read(null)).note]).toEqual([[], 'container.unread'])
  })
})

describe('an energy system', () => {
  const read = (part: object = {}, pump: unknown = { deviceId: null }, display: object | null = null): StatusAnswer => answer({ 'energy-system': { ...energyStatus(NOW), ...part }, [HEAT_PUMP]: pump, [DEVICE_ROW]: deviceRow(1, 'energy-system', 'Sample', { display }) })
  it('says what flows now, and which way', () => {
    const shown = view('energy-system', read())
    expect([shown.headline, shown.subline, shown.model.look.tone]).toEqual(['energy.producing', '3.24 kW', 'primary'])
    expect(lines(shown)).toMatchObject({ solar: '3.24 kW', grid: 'energy.export · 0.62 kW', storage: 'energy.charging · 0.9 kW · 74%', house: '0.78 kW', heatPump: '0.94 kW' })
  })
  it('adds up the day as the web card does', () => {
    expect(lines(view('energy-system', read()))).toMatchObject({ produced: '12.4 kWh', consumed: '9.6 kWh', household: '6.2 kWh', imported: '3.1 kWh', exported: '4.6 kWh', selfSufficiency: '68%', pumpToday: '3.4 kWh', pumpShare: '55%', charged: '5.1 kWh', discharged: '3.8 kWh', health: '97%', autonomy: '≈ 4.3 h' })
  })
  it('at night says where the house draws from', () => {
    const dark = { solar: { powerW: 0, todayKwh: 0 } }
    expect(view('energy-system', read({ ...dark, storage: { ...energyStatus(NOW).storage, powerW: -700 } })).subline).toBe('energy.fromBattery')
    expect(view('energy-system', read({ ...dark, grid: { powerW: 800 } })).subline).toBe('energy.fromGrid')
    expect(view('energy-system', read(dark)).headline).toBe('energy.notProducing')
  })
  it('a branch it does not have is left out, one that does not answer is a dash, and a real zero is zero', () => {
    const shown = view('energy-system', read({ solar: { powerW: null, todayKwh: 0 }, grid: { powerW: null }, heatPump: null, storage: null }))
    expect(shown.headline).toBe('—')
    expect(lines(shown)).toMatchObject({ solar: null, grid: null, produced: '0 kWh', imported: null })
    expect(groups(shown)).toEqual(['now', 'today'])
    expect(lines(view('energy-system', read({ storage: { powerW: null, stateOfChargePct: 74 } })))).toMatchObject({ storage: '— · 74%' })
  })
  it('a linked heat pump is read from its own device, never from the system', () => {
    expect(lines(view('energy-system', read({}, linkedPump)))).toMatchObject({ heatPump: '0.94 kW', pumpToday: '3.4 kWh', copToday: '4.09', copNow: '4' })
    expect(lines(view('energy-system', read({}, { ...linkedPump, status: null, thermalKwh: null, electricalKwh: null })))).toMatchObject({ heatPump: null, pumpToday: null, copToday: null, copNow: null })
    expect(Object.keys(lines(view('energy-system', read())))).not.toContain('copNow')
  })
  it('writes as many decimals as the operator chose, and never a trace as zero', () => {
    expect(lines(view('energy-system', read({}, null, { precision: 1 })))).toMatchObject({ solar: '3.2 kW', produced: '12.4 kWh' })
    expect(lines(view('energy-system', read({ solar: { powerW: 3240, todayKwh: 0.001 } })))).toMatchObject({ produced: '<0.01 kWh' })
  })
})

describe('a weather source', () => {
  const read = (part: object = {}): StatusAnswer => answer({ weather: { ...weatherStatus(NOW), ...part } })
  const hub: Partial<HeroModel> = { title: tx('Partly cloudy'), facts: [{ id: 'reading', icon: 'droplets', text: tx('58%'), tone: 'muted' }] }
  it('says the temperature, the sky in the hub\'s word, and every reading of its card once', () => {
    const shown = view('weather', read(), {}, hub)
    expect([shown.headline, shown.subline, shown.since, shown.model.facts]).toEqual(['17.6°C', 'Partly cloudy', { at: NOW - 300_000, kind: 'updated' }, []])
    expect(lines(shown)).toEqual({ humidity: '58%', windSpeed: '4.2 m/s', windBearing: 'NW', pressure: '1,016 hPa' })
    expect(view('weather', read(), { units: { system: 'imperial', temperature: 'fahrenheit' } }).headline).toBe('63.7°F')
  })
  it('a reading it does not give is a dash, and an unknown sky is not named', () => {
    const shown = view('weather', read({ temperature: null, pressure: null, condition: null }), {}, hub)
    expect([shown.headline, shown.subline, lines(shown).pressure]).toEqual(['—', '', null])
    expect(view('weather', answer({ weather: null })).note).toBe('status.unread')
  })
})

describe('a notifier', () => {
  const read = (part: object = {}, methods: Methods = {}): StatusAnswer => answer({ notifier: { ...notifierStatus(NOW), ...part } }, methods)
  it('says that it is ready, or why the last one did not go', () => {
    expect([view('notifier', read()).headline, view('notifier', read()).problem]).toEqual(['notifier.ready', null])
    const failed = view('notifier', read({ lastError: 'No route' }))
    expect([failed.headline, failed.problem, failed.model.look.tone]).toEqual(['notifier.failed', 'No route', 'danger'])
  })
  it('never sent is not sent long ago', () => {
    expect(lines(view('notifier', read({ lastSentAt: 0, queueDepth: 2 })))).toEqual({ lastSent: 'notifier.neverSent', queued: '2' })
    expect(view('notifier', read()).groups[0]?.rows[0]?.at).toBe(NOW - 2 * 3_600_000)
  })
  it('sends a test for an administrator, where it can', () => {
    expect(buttons(view('notifier', read()))).toEqual(['notifier.test=notifier.test'])
    for (const shown of [view('notifier', read(), { admin: false }), view('notifier', read({}, { notifier: [] }))]) expect(buttons(shown)).toEqual([])
  })
})
