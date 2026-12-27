/**
 * Turns what the phone just read into the hub's `report` input — or into nothing.
 *
 * Rules this file holds (planning#946):
 *  - never a made-up position: only fixes `fix.ts` accepted come here, each with its own time;
 *  - `at` is the moment the readings were taken, never the moment of the send; a fix keeps its own `fixAt`;
 *  - a reading the operator switched off is never put in the report, whatever the sensor said;
 *  - a reading the sensor could not give (iOS answers -1 for "unknown") is left out, not zeroed.
 */
import type { CapInput } from '../data/cap-types.js'
import { finite, type PersonalFix, type RawFix } from './fix.js'
import type { PositionAccess } from './position-access.js'
import type { PersonalDeviceSettings } from './settings.js'

/**
 * The hub's `report` input. `positionAccess` is typed here, and only here, until the published `@dominevo/types`
 * carries it (planning#1317); a hub that does not know it drops it.
 */
export type PersonalDeviceReport = CapInput<'personalDeviceApp', 'report'> & { readonly positionAccess?: PositionAccess }

const SSID_MAX = 64
/** What the OSes answer when they cannot name the network. */
const UNKNOWN_SSIDS = new Set(['', '<unknown ssid>', 'unknown ssid', '<none>', '0x'])

export interface RawReadings {
  /** Ms epoch the set of readings was taken. */
  readonly takenAt: number
  readonly location?: RawFix | null
  /** 0..1 as the OS gives it, -1 for unknown. */
  readonly batteryLevel?: number | null
  readonly charging?: boolean | null
  readonly linkType?: 'wifi' | 'cellular' | 'none' | null
  readonly ssid?: string | null
  readonly appState?: 'foreground' | 'background' | null
  readonly steps?: number | null
  readonly pressureHpa?: number | null
  readonly lux?: number | null
  readonly freeStorageBytes?: number | null
}

export type SkippedReading = 'location-missing' | 'battery-unknown' | 'link-unknown'

export interface BuiltReport {
  /** `null` when nothing was left to report. */
  readonly report: PersonalDeviceReport | null
  readonly skipped: readonly SkippedReading[]
}

function cleanSsid(raw: string | null | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (UNKNOWN_SSIDS.has(trimmed.toLowerCase())) return undefined
  return trimmed.slice(0, SSID_MAX)
}

export interface BuildReportInput {
  readonly deviceId: number
  readonly installationId: string
  readonly settings: PersonalDeviceSettings
  readonly readings: RawReadings
  /** The positions to carry, oldest first. */
  readonly locations: readonly PersonalFix[]
  /** null when the permission could not be read. */
  readonly access: PositionAccess | null
}

export interface FixReportInput {
  readonly deviceId: number
  readonly installationId: string
  readonly at: number
  readonly locations: readonly PersonalFix[]
}

/**
 * Positions and nothing else: what goes while a malformed one is being looked for (`trail.ts`). With none it is the
 * bare envelope, which asks the hub whether the report itself is good (`envelope-proof.ts`).
 */
export function buildFixReport({ deviceId, installationId, at, locations }: FixReportInput): PersonalDeviceReport {
  // The hub takes 1..500 positions or no field at all, never an empty list.
  return locations.length === 0 ? { deviceId, installationId, at } : { deviceId, installationId, at, locations: [...locations] }
}

export function buildReport({ deviceId, installationId, settings, readings, locations, access }: BuildReportInput): BuiltReport {
  const skipped: SkippedReading[] = []
  const report: { -readonly [K in keyof PersonalDeviceReport]: PersonalDeviceReport[K] } = {
    deviceId,
    installationId,
    at: readings.takenAt,
    ...(access === null ? {} : { positionAccess: access }),
  }
  let carries = false

  if (settings.location) {
    if (locations.length > 0) {
      report.locations = [...locations]
      carries = true
    } else skipped.push('location-missing')
  }

  if (settings.battery) {
    const level = readings.batteryLevel
    if (finite(level) && level >= 0 && level <= 1 && typeof readings.charging === 'boolean') {
      report.battery = { level: Math.round(level * 100), charging: readings.charging }
      carries = true
    } else skipped.push('battery-unknown')
  }

  if (settings.network) {
    const type = readings.linkType
    if (type === 'wifi' || type === 'cellular' || type === 'none') {
      // the Wi-Fi name says where the phone is: only where the position may go, with its own switch, and only on Wi-Fi
      const ssid = settings.location && settings.wifiName && type === 'wifi' ? cleanSsid(readings.ssid) : undefined
      report.network = ssid === undefined ? { type } : { type, ssid }
      carries = true
    } else skipped.push('link-unknown')
  }

  if (settings.appState && readings.appState) {
    report.appState = readings.appState
    carries = true
  }

  const extra: NonNullable<PersonalDeviceReport['readings']> = {
    ...(settings.steps && finite(readings.steps) && readings.steps >= 0 ? { steps: Math.floor(readings.steps) } : {}),
    ...(settings.barometer && finite(readings.pressureHpa) && readings.pressureHpa > 0 ? { pressure: readings.pressureHpa } : {}),
    ...(settings.ambientLight && finite(readings.lux) && readings.lux >= 0 ? { ambientLight: readings.lux } : {}),
    ...(settings.freeStorage && finite(readings.freeStorageBytes) && readings.freeStorageBytes >= 0
      ? { freeStorage: readings.freeStorageBytes }
      : {}),
  }
  if (Object.keys(extra).length > 0) {
    report.readings = extra
    carries = true
  }

  return { report: carries ? report : null, skipped }
}
