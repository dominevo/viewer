/**
 * Turns what the phone just read into the hub's `report` input — or into nothing.
 *
 * Rules this file holds (planning#946):
 *  - never a made-up position: no fix, a non-finite or out-of-range one, or the (0,0) a failed read is padded with
 *    is left out, and a fix too old to be "now" is left out rather than sent as fresh;
 *  - `at` is the moment the readings were taken, never the moment of the send; a fix keeps its own `fixAt`;
 *  - a reading the operator switched off is never put in the report, whatever the sensor said;
 *  - a reading the sensor could not give (iOS answers -1 for "unknown") is left out, not zeroed.
 */
import type { CapInput } from '../data/cap-types.js'
import type { PersonalDeviceSettings } from './settings.js'

export type PersonalDeviceReport = CapInput<'personalDeviceApp', 'report'>

/** A fix older than this at the time of the report is history, not a position. */
export const MAX_FIX_AGE_MS = 10 * 60 * 1000
/** A fix stamped in the future by more than this is a broken clock, not a position. */
const MAX_FIX_FUTURE_MS = 60 * 1000
const SSID_MAX = 64
/** What the OSes answer when they cannot name the network. */
const UNKNOWN_SSIDS = new Set(['', '<unknown ssid>', 'unknown ssid', '<none>', '0x'])

export interface RawFix {
  readonly latitude: number
  readonly longitude: number
  readonly accuracy?: number | null
  readonly heading?: number | null
  readonly speed?: number | null
  /** Ms epoch the OS took the fix. */
  readonly timestamp: number
  /** The OS says a mock provider made this fix (Android developer option): never a position. */
  readonly mocked?: boolean
}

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

export type SkippedReading = 'location-missing' | 'location-invalid' | 'location-stale' | 'battery-unknown' | 'link-unknown'

export interface BuiltReport {
  /** `null` when nothing was left to report. */
  readonly report: PersonalDeviceReport | null
  readonly skipped: readonly SkippedReading[]
}

function finite(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

type LocationPart = NonNullable<PersonalDeviceReport['locations']>[number]

function buildLocation(fix: RawFix | null | undefined, takenAt: number): { part?: LocationPart; skipped?: SkippedReading } {
  if (fix === null || fix === undefined) return { skipped: 'location-missing' }
  const { latitude, longitude } = fix
  const valid =
    finite(latitude) &&
    finite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    // exactly (0,0) is what a failed read is padded with, not a place the operator is
    !(latitude === 0 && longitude === 0) &&
    finite(fix.timestamp) &&
    fix.mocked !== true
  if (!valid) return { skipped: 'location-invalid' }
  const age = takenAt - fix.timestamp
  if (age > MAX_FIX_AGE_MS || age < -MAX_FIX_FUTURE_MS) return { skipped: 'location-stale' }
  const part: LocationPart = {
    latitude,
    longitude,
    fixAt: fix.timestamp,
    ...(finite(fix.accuracy) && fix.accuracy >= 0 ? { accuracy: fix.accuracy } : {}),
    // iOS answers a negative heading / speed when it has none
    ...(finite(fix.heading) && fix.heading >= 0 && fix.heading <= 360 ? { heading: fix.heading } : {}),
    ...(finite(fix.speed) && fix.speed >= 0 ? { speed: fix.speed } : {}),
  }
  return { part }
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
}

export function buildReport({ deviceId, installationId, settings, readings }: BuildReportInput): BuiltReport {
  const skipped: SkippedReading[] = []
  const report: { -readonly [K in keyof PersonalDeviceReport]: PersonalDeviceReport[K] } = {
    deviceId,
    installationId,
    at: readings.takenAt,
  }
  let carries = false

  if (settings.location) {
    const built = buildLocation(readings.location, readings.takenAt)
    if (built.part !== undefined) {
      report.locations = [built.part]
      carries = true
    } else if (built.skipped !== undefined) skipped.push(built.skipped)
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
      // the Wi-Fi name is a place hint: only with its own switch, and only on Wi-Fi
      const ssid = settings.wifiName && type === 'wifi' ? cleanSsid(readings.ssid) : undefined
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
