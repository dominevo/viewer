// i18n-ok-file: invented devices for the screenshots and the specs of the device page; never shown to an operator
/**
 * What the hub's own builder writes for invented devices (`scripts/generate-device-page-samples.mjs`), with its times moved
 * to the present: the kinds a newer hub describes with a page part, in the states each one has, and the kinds the page drew
 * before. With them, what the hub records of each device: its charts are drawn from nothing else.
 */
import type { HeroModel } from '@dominevo/types'

import { parseHeroModel } from '../../hero/hero-parse.js'
import type { StatusAnswer } from '../kind-status.js'
import { CONTAINER_PARTS, DEVICE_ROW, GATEWAY_LINK, HEAT_PUMP, WORKLOAD_HOST, WORKLOAD_OPTIONS } from '../kind-reads.js'
import { CONTAINER_CHILDREN, cycleStatus, deviceRow, energyStatus, eventStatus, feederStatus, fountainStatus, GATEWAY_FACTS, GATEWAY_PAGE, HOST_CAN, hostStatus, linkedPump, notifierStatus, stationStatus, updateStatus, vehicleStatus, weatherStatus, WORKLOAD_CAN, workloadStatus } from './status-answers.js'
import recorded from './hub-models.generated.json'

const YEAR = 365 * 86_400_000

/** A number near the moment of the recording is a time; everything else is as it was. */
function toPresent(value: unknown, shift: number): unknown {
  if (typeof value === 'number') return Math.abs(value - recorded.now) < YEAR ? value + shift : value
  if (Array.isArray(value)) return value.map((entry: unknown) => toPresent(entry, shift))
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, toPresent(entry, shift)]))
}

export type KindSample = keyof typeof recorded.samples
const isSample = (name: string): name is KindSample => name in recorded.samples

function read(name: string, raw: unknown): HeroModel {
  const model = parseHeroModel(toPresent(raw, Date.now() - recorded.now))
  if (model === null) throw new Error(`${name}: the app cannot read this model`)
  return model
}

export const KIND_SAMPLE_NAMES: readonly KindSample[] = Object.keys(recorded.samples).filter(isSample)
export const kindSample = (name: KindSample): HeroModel => read(name, recorded.samples[name])
export const kindSamples = (): ReadonlyMap<string, HeroModel> => new Map(KIND_SAMPLE_NAMES.map((name) => [name, kindSample(name)]))

/** The kinds that need no page part; the specs of those build their own cases in `device-models.ts`. */
export const earlierSamples = (): ReadonlyMap<string, HeroModel> => new Map(Object.entries(recorded.earlier).map(([name, raw]) => [name, read(name, raw)]))

/** The kinds the page reads from their own capability, and a person and a phone with no position. */
export const statusSamples = (): ReadonlyMap<string, HeroModel> => new Map(Object.entries(recorded.status).map(([name, raw]) => [name, read(name, raw)]))

/** A camera in the states its page tells apart; whether it sleeps or is switched off is not in its model. */
export const cameraSamples = (): ReadonlyMap<string, HeroModel> => new Map(Object.entries(recorded.cameras).map(([name, raw]) => [name, read(name, raw)]))

/** What the capabilities of one of them answer; `null` = it is not such a device. */
export function sampleAnswer(model: HeroModel, now: number): StatusAnswer | null {
  const feeder = feederStatus(now)
  const status: Readonly<Record<number, StatusAnswer['status']>> = {
    9180: { 'weather-station': stationStatus(now) },
    9181: { 'pet-feeder': { ...feeder, supportsMarkRefilled: true, powerSource: 'mains', batteryPower: 88 } },
    9182: { 'pet-feeder': { ...feeder, isDualHopper: true, food1: 70, food2: 12, lowFood: true, error: 'Outlet blocked' } },
    9183: { 'pet-feeder': { ...feeder, feeding: true } },
    9184: { 'pet-fountain': fountainStatus(now), 'pump-cycle': cycleStatus },
    9185: { update: updateStatus },
    9186: { 'event-emitter': eventStatus(now) },
    9187: {},
    9188: {},
    9301: { workload: workloadStatus(now), [WORKLOAD_OPTIONS]: WORKLOAD_CAN, [WORKLOAD_HOST]: deviceRow(9302, 'workload', 'Sample host') },
    9302: { workload: hostStatus(now), [WORKLOAD_OPTIONS]: HOST_CAN },
    9303: { workload: { ...workloadStatus(now), state: 'crashed', since: now - 540_000, hostDeviceId: null }, [WORKLOAD_OPTIONS]: WORKLOAD_CAN },
    9311: { [DEVICE_ROW]: deviceRow(9311, 'gateway', 'Sample hub', { metadata: GATEWAY_FACTS }), [GATEWAY_LINK]: { link: GATEWAY_PAGE } },
    9321: { [CONTAINER_PARTS]: CONTAINER_CHILDREN },
    9341: { weather: weatherStatus(now) },
    9342: { notifier: notifierStatus(now) },
    9351: { vehicle: vehicleStatus(now) },
    9352: { vehicle: vehicleStatus(now) },
    9353: { vehicle: { ...vehicleStatus(now), reportedAt: null } },
    9361: {},
    9362: {},
    9363: {},
    9364: {},
    9365: {},
    9366: {},
    9367: {},
    9368: {},
    9369: {},
    9331: { 'energy-system': energyStatus(now), [DEVICE_ROW]: deviceRow(9331, 'energy-system', 'Sample energy'), [HEAT_PUMP]: linkedPump },
    9332: { 'energy-system': { ...energyStatus(now), solar: { powerW: 0, todayKwh: 0 }, grid: { powerW: null, importTodayKwh: null, exportTodayKwh: 0 }, heatPump: null, storage: null }, [DEVICE_ROW]: deviceRow(9332, 'energy-system', 'Sample meter'), [HEAT_PUMP]: { deviceId: null } },
  }
  const own = status[model.deviceId]
  const besides = model.type === 'gateway' ? ['reboot', 'device-admin-link'] : []
  return own === undefined ? null : { status: own, methods: new Map([...Object.keys(own), ...besides].map((cap): [string, null] => [cap, null])) }
}

/** `deviceHistory.listSeries` for one of these devices, as the hub answers it. */
export function recordedSeries(deviceId: number): readonly Readonly<Record<string, unknown>>[] {
  const series: Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>> = recorded.recorded
  return series[String(deviceId)] ?? []
}
