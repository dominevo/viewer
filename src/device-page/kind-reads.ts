/**
 * kind-reads — what the page of some kinds needs beyond their capability's own status (planning#1422): what a workload can
 * do and where it runs, a gateway's facts and its own page, the parts of a container, the heat pump an energy system is
 * linked to. Each answer is kept by name beside the statuses (`kind-status.ts`); `null` = it could not be read.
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
}
export interface KindRead {
  readonly name: string
  readonly read: (input: KindReadInput) => Promise<unknown>
}

/** More parts than this are counted for reachability only, as on the web card: a battery each is too many calls. */
const BATTERY_READ_MAX = 50

const deviceRow = (client: Client, deviceId: number): Promise<unknown> => capQuery(client, 'deviceManager', 'getDevice', { deviceId })

/** `none` = it answered and keeps no level; `null` = it could not be read, which is neither. */
async function levelOf(client: Client, deviceId: number): Promise<number | 'none' | null> {
  try {
    const level = (await capQuery(client, 'deviceState', 'getCapSlice', { deviceId, capName: 'battery' }, { rethrow: true }))?.['level']
    return typeof level === 'number' ? level : 'none'
  } catch {
    return null
  }
}

async function partsOf({ client, deviceId }: KindReadInput): Promise<unknown> {
  const children = await capQuery(client, 'deviceManager', 'getChildren', { parentDeviceId: deviceId })
  if (children === null) return null
  const levels = await Promise.all(children.map(({ id }, i) => (i < BATTERY_READ_MAX ? levelOf(client, id) : null)))
  return children.map(({ id, name, online }, i) => ({ id, name, online, battery: levels[i] ?? null }))
}

async function dayTotal(client: Client, deviceId: number, field: 'thermalKwh' | 'electricalKwh', now: number): Promise<number | null> {
  const from = new Date(now).setHours(0, 0, 0, 0)
  const input = { deviceId, key: `cap:heat-pump-status.energy.${field}`, scope: '', from, to: now, resolution: 'auto', maxPoints: 800 } as const
  const answer: CapOutput<'deviceHistory', 'query'> | null = await capQuery(client, 'deviceHistory', 'query', input)
  return answer === null || answer.truncated === true ? null : counterDayTotal(answer.series[0] ?? null, from)
}

/** The operator may link the heat pump to a device of its own: that one is then read, and never mixed with the system's branch. */
async function linkedPump({ client, deviceId, last }: KindReadInput): Promise<unknown> {
  const links = await capQuery(client, 'coreBlocks', 'getCapLinks', { deviceId })
  // Links that are not loaded yet are not known to be none.
  if (links === null || links.status === 'not-loaded') return null
  const link = links.links.find((l) => l.cap === 'energy-system' && l.linkId === 'heat-pump')
  const source = link?.state === 'linked' ? link.source.deviceId : null
  if (source === null) return { deviceId: null }
  const now = Date.now()
  const [status, thermalKwh, electricalKwh] = await Promise.all([capQuery(client, 'heatPumpStatus', 'getStatus', { deviceId: source }), dayTotal(client, source, 'thermalKwh', now), dayTotal(client, source, 'electricalKwh', now)])
  const before = LinkedPumpSchema.safeParse(last)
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
      read: async ({ client, deviceId, bound, admin }) => (admin && bound('device-admin-link') ? { link: await capQuery(client, 'deviceAdminLink', 'getAdminLink', { deviceId }) } : { link: null }),
    },
  ],
  container: [{ name: CONTAINER_PARTS, read: partsOf }],
  'energy-system': [
    { name: DEVICE_ROW, read: ({ client, deviceId }) => deviceRow(client, deviceId) },
    { name: HEAT_PUMP, read: linkedPump },
  ],
}
