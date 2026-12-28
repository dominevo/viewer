/** The answers behind the pages of a workload, a gateway, a container, an energy system and a vehicle, as far as the pages read them. */
import { z } from 'zod'

const reading = z.number().nullable().default(null)
const words = z.string().nullable().default(null)
const flag = z.boolean().nullable().default(null)

export const WorkloadHostSchema = z.object({ hostDeviceId: reading })
export const WorkloadSchema = WorkloadHostSchema.extend({
  /** `null` = not known, which is never "stopped". */
  state: words,
  since: reading,
  image: words,
  os: words,
  version: words,
  autostart: flag,
  resources: z.object({
    cpuPercent: reading,
    memoryUsedBytes: reading,
    memoryPercent: reading,
    memoryLimitBytes: reading,
    vcpus: reading,
    diskUsedBytes: reading,
    diskTotalBytes: reading,
    netRxKbps: reading,
    netTxKbps: reading,
    load1: reading,
    temperature: reading,
  }),
  ports: z.array(z.object({ port: z.number(), hostPort: reading, hostIp: words, protocol: z.string() })).default([]),
  addresses: z.array(z.string()).default([]),
  updateAvailable: flag,
})
export type WorkloadReading = z.infer<typeof WorkloadSchema>

const can = z.boolean().default(false)
export const WorkloadOptionsSchema = z.object({
  supportsStart: can,
  supportsStop: can,
  supportsRestart: can,
  supportsPause: can,
  supportsForceStop: can,
  hasResources: can,
  hasPorts: can,
  hasAddresses: can,
  hasAutostart: can,
  hasUpdateCheck: can,
})
export type WorkloadCan = z.infer<typeof WorkloadOptionsSchema>

export const DeviceRowSchema = z.object({
  name: z.string(),
  online: flag,
  metadata: z.record(z.string(), z.unknown()).nullish(),
  display: z.object({ precision: z.number().int().min(0).max(20).optional() }).nullish(),
})
/** The machine a workload runs on. */
export const HostRowSchema = z.object({ id: z.number(), name: z.string() })
export const AdminLinkSchema = z.object({ link: z.object({ url: z.string(), label: z.string(), target: z.string().default('device') }).nullable() })

export const ContainerPartsSchema = z.array(z.object({ id: z.number(), name: z.string(), online: z.boolean(), battery: z.union([z.number(), z.literal('none')]).nullable() }))
export type ContainerPart = z.infer<typeof ContainerPartsSchema>[number]

const consumer = z.object({ powerW: reading, todayKwh: reading }).nullable().default(null)
export const EnergySchema = z.object({
  solar: consumer,
  grid: z.object({ powerW: reading, importTodayKwh: reading, exportTodayKwh: reading }).nullable().default(null),
  house: consumer,
  heatPump: consumer,
  storage: z.object({ stateOfChargePct: reading, storedKwh: reading, powerW: reading, chargedTodayKwh: reading, dischargedTodayKwh: reading, healthPct: reading }).nullable().default(null),
})
export type EnergyReading = z.infer<typeof EnergySchema>

/** What each meter has counted since it was fitted, and when that was read. */
export const EnergyNowSchema = z.object({
  solar: z.object({ powerW: reading, energyKwh: reading }).nullable().default(null),
  grid: z.object({ powerW: reading, importKwh: reading, exportKwh: reading }).nullable().default(null),
  heatPump: z.object({ powerW: reading, energyKwh: reading }).nullable().default(null),
  storage: z.object({ powerW: reading, chargedKwh: reading, dischargedKwh: reading }).nullable().default(null),
  lastFetchedAt: z.number(),
})
export type EnergyNow = z.infer<typeof EnergyNowSchema>

/** `null` = the car does not report it, which is never "off" or "closed". */
export const VehicleSchema = z.object({ range: reading, engineOn: flag, trunkOpen: flag, hoodOpen: flag, auxBatteryLevel: reading, reportedAt: reading })

export const LinkedPumpSchema = z.object({
  /** `null` = the system is linked to none, and its own branch stands. */
  deviceId: z.number().nullable(),
  status: z.object({ power: z.object({ thermalW: reading, electricalW: reading }) }).nullable().default(null),
  thermalKwh: reading,
  electricalKwh: reading,
})
export type LinkedPump = z.infer<typeof LinkedPumpSchema>
