/**
 * kind-reads — what the page of some kinds needs beyond their capability's own status (planning#1422): what a workload can
 * do and where it runs, a gateway's facts and its own page, the parts of a container, the heat pump an energy system is
 * linked to. Each answer is kept by name beside the statuses (`kind-status.ts`); `null` = it could not be read.
 *
 * The statuses are read again at a state change of nearly any device. What costs a call for each part, or a query of the
 * history, or hardly ever changes, is therefore `held` for a minute, as on the web card.
 */
import { capQuery } from '../data/cap-query.js'
import type { CapOutput } from '../data/cap-types.js'
import { counterDayTotal } from './energy-figures.js'
import { LinkedPumpSchema, WorkloadHostSchema } from './kind-schemas.js'

export const WORKLOAD_OPTIONS = 'workload/options'
export const WORKLOAD_HOST = 'workload/host'
export const DEVICE_ROW = 'device/row'
export const GATEWAY_LINK = 'gateway/admin-link'
export const CONTAINER_PARTS = 'container/parts'
export const HEAT_PUMP = 'energy/heat-pump'

type Client = Record<string, unknown>
export interface KindReadInput {
  readonly client: Client
  readonly deviceId: number
  /** The capabilities the device is bound to. */
  readonly bound: (cap: string) => boolean
  readonly admin: boolean
  /** The statuses read just before. */
  readonly status: Readonly<Record<string, unknown>>
  /** What this same read answered last; `null` = nothing yet. */
  readonly last: unknown
  /**
   * The answer to a read that throws when it fails, asked again only after a while; its last good answer stands in for one
   * that failed, `null` where there is none.
   */
  readonly held: <T>(key: readonly (string | number)[], read: () => Promise<T>) => Promise<T | null>
}
export interface KindRead {
  readonly name: string
  readonly read: (input: KindReadInput) => Promise<unknown>
}

/** More parts than this are counted for reachability only, as on the web card: a battery each is too many calls. */
const BATTERY_READ_MAX = 50

const deviceRow = (client: Client, deviceId: number): Promise<unknown> => capQuery(client, 'deviceManager', 'getDevice', { deviceId })

/** `none` = it answered and keeps no level; one that could not be read is neither. */
async function levelOf(client: Client, deviceId: number): Promise<number | 'none'> {
  const level = (await capQuery(client, 'deviceState', 'getCapSlice', { deviceId, capName: 'battery' }, { rethrow: true }))?.['level']
  return typeof level === 'number' ? level : 'none'
}

async function partsOf({ client, deviceId, held }: KindReadInput): Promise<unknown> {
  const children = await capQuery(client, 'deviceManager', 'getChildren', { parentDeviceId: deviceId })
  if (children === null) return null
  const levels = await Promise.all(children.map(({ id }, i) => (i < BATTERY_READ_MAX ? held(['battery', id], () => levelOf(client, id)) : null)))
  return children.map(({ id, name, online }, i) => ({ id, name, online, battery: levels[i] ?? null }))
}

type PumpTotal = 'thermalKwh' | 'electricalKwh'

async function dayTotal(client: Client, deviceId: number, field: PumpTotal, from: number, now: number): Promise<number | null> {
  const input = { deviceId, key: `cap:heat-pump-status.energy.${field}`, scope: '', from, to: now, resolution: 'auto', maxPoints: 800 } as const
  const answer: CapOutput<'deviceHistory', 'query'> | null = await capQuery(client, 'deviceHistory', 'query', input, { rethrow: true })
  if (answer === null) throw new Error(`device ${deviceId}: no history client`)
  return answer.truncated === true ? null : counterDayTotal(answer.series[0] ?? null, from)
}

/** The device the heat pump is linked to; `null` = none. */
async function pumpLink(client: Client, deviceId: number): Promise<{ readonly deviceId: number | null }> {
  const links = await capQuery(client, 'coreBlocks', 'getCapLinks', { deviceId }, { rethrow: true })
  // Links that are not loaded yet are not known to be none.
  if (links === null || links.status === 'not-loaded') throw new Error(`device ${deviceId}: links not known`)
  const link = links.links.find((l) => l.cap === 'energy-system' && l.linkId === 'heat-pump')
  return { deviceId: link?.state === 'linked' ? link.source.deviceId : null }
}

/** The operator may link the heat pump to a device of its own: that one is then read, and never mixed with the system's branch. */
async function linkedPump({ client, deviceId, last, held }: KindReadInput): Promise<unknown> {
  const before = LinkedPumpSchema.safeParse(last)
  const link = (await held(['pump-link', deviceId], () => pumpLink(client, deviceId))) ?? (before.success ? before.data : null)
  if (link === null) return null
  const source = link.deviceId
  if (source === null) return { deviceId: null }
  const now = Date.now()
  const from = new Date(now).setHours(0, 0, 0, 0)
  // By the day it counts: a total that could not be read again is never yesterday's.
  const total = (field: PumpTotal): Promise<number | null> => held(['pump-total', source, field, from], () => dayTotal(client, source, field, from, now))
  const [status, thermalKwh, electricalKwh] = await Promise.all([capQuery(client, 'heatPumpStatus', 'getStatus', { deviceId: source }), total('thermalKwh'), total('electricalKwh')])
  const kept = before.success && before.data.deviceId === source ? before.data.status : null
  return { deviceId: source, status: status ?? kept, thermalKwh, electricalKwh }
}

export const KIND_READS: Readonly<Record<string, readonly KindRead[]>> = {
  workload: [
    { name: WORKLOAD_OPTIONS, read: ({ client, deviceId }) => capQuery(client, 'workload', 'getOptions', { deviceId }) },
    {
      name: WORKLOAD_HOST,
      read: async ({ client, status }) => {
        const own = WorkloadHostSchema.safeParse(status['workload'])
        return own.success && own.data.hostDeviceId !== null ? deviceRow(client, own.data.hostDeviceId) : null
      },
    },
  ],
  gateway: [
    { name: DEVICE_ROW, read: ({ client, deviceId }) => deviceRow(client, deviceId) },
    {
      name: GATEWAY_LINK,
      // The hub tells the address to an administrator only.
      read: async ({ client, deviceId, bound, admin, held }) =>
        admin && bound('device-admin-link') ? held(['admin-link', deviceId], async () => ({ link: await capQuery(client, 'deviceAdminLink', 'getAdminLink', { deviceId }, { rethrow: true }) })) : { link: null },
    },
  ],
  container: [{ name: CONTAINER_PARTS, read: partsOf }],
  'energy-system': [
    { name: DEVICE_ROW, read: ({ client, deviceId }) => deviceRow(client, deviceId) },
    { name: HEAT_PUMP, read: linkedPump },
  ],
}
