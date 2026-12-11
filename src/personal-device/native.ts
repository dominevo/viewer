/**
 * The native modules personal-device reporting needs, and the only door to them.
 *
 * Each is loaded through `optionalModule`: a binary built before this feature has none of them, and an OTA can reach
 * one by mistake — the cost of a plain import there is a crash at every launch. A missing module hides the
 * feature (`personalDeviceSupported()` is false); it never throws.
 */
import { Platform } from 'react-native'
import { optionalModule } from '../device-cert/optional-module.js'

export type LocationModule = typeof import('expo-location')
export type LocationNextModule = typeof import('expo-location/next')
export type TaskManagerModule = typeof import('expo-task-manager')
export type SignificantLocationModule = typeof import('../../modules/dominevo-significant-location/src/index.js').default
export type NetworkModule = typeof import('expo-network')
export type SensorsModule = typeof import('expo-sensors')
export type BatteryModule = typeof import('expo-battery')
export type FileSystemModule = typeof import('expo-file-system')
export type NetInfoModule = typeof import('@react-native-community/netinfo')

/* eslint-disable @typescript-eslint/no-require-imports -- each is native-backed and may be absent from the binary */
export const loadLocation = (): LocationModule | null => optionalModule(() => require('expo-location'))
export const loadLocationNext = (): LocationNextModule | null => optionalModule(() => require('expo-location/next'))
export const loadTaskManager = (): TaskManagerModule | null => optionalModule(() => require('expo-task-manager'))
/**
 * The iOS significant-change monitor (planning#1120): the module only when this binary has it AND it carries the
 * marker, so an OTA JS on an older binary falls back to the low-power updates and never reaches a missing function.
 * The relative path is the module's own folder; the package link resolves to the same files in a full install.
 */
export const loadSignificantLocation = (): NonNullable<SignificantLocationModule> | null =>
  significantNativeOf(
    optionalModule(() => require('../../modules/dominevo-significant-location/src/index').default),
    Platform.OS,
  )
export const loadNetwork = (): NetworkModule | null => optionalModule(() => require('expo-network'))
export const loadSensors = (): SensorsModule | null => optionalModule(() => require('expo-sensors'))
export const loadBattery = (): BatteryModule | null => optionalModule(() => require('expo-battery'))
export const loadFileSystem = (): FileSystemModule | null => optionalModule(() => require('expo-file-system'))
export const loadNetInfo = (): NetInfoModule | null => optionalModule(() => require('@react-native-community/netinfo'))
/* eslint-enable @typescript-eslint/no-require-imports */

/** Which modules a binary has; each field is a plain boolean so the matrix is testable. */
/** The marker gate: iOS only, and only a binary that says it has the monitor (`significantChangeVersion >= 1`). */
export function significantNativeOf(native: SignificantLocationModule | null, os: string): NonNullable<SignificantLocationModule> | null {
  if (os !== 'ios' || native === null || native === undefined) return null
  return (native.significantChangeVersion ?? 0) >= 1 ? native : null
}

export interface NativeAvailability {
  readonly os: string
  readonly location: boolean
  readonly taskManager: boolean
  readonly network: boolean
  readonly sensors: boolean
  readonly netInfo: boolean
}

/** Which module loaders to ask; the real ones by default, a table in specs. */
export interface NativeLoaders {
  readonly location: () => unknown
  readonly locationNext: () => unknown
  readonly taskManager: () => unknown
  readonly network: () => unknown
  readonly sensors: () => unknown
  readonly netInfo: () => unknown
}

const REAL_LOADERS: NativeLoaders = {
  location: loadLocation,
  locationNext: loadLocationNext,
  taskManager: loadTaskManager,
  network: loadNetwork,
  sensors: loadSensors,
  netInfo: loadNetInfo,
}

export function readNativeAvailability(load: NativeLoaders = REAL_LOADERS): NativeAvailability {
  return {
    os: Platform.OS,
    // Both halves of expo-location are needed: the classic API for permissions, `/next` for background delivery.
    location: load.location() !== null && load.locationNext() !== null,
    taskManager: load.taskManager() !== null,
    network: load.network() !== null,
    sensors: load.sensors() !== null,
    netInfo: load.netInfo() !== null,
  }
}

export function personalDeviceSupportedOn(a: NativeAvailability): boolean {
  return (a.os === 'ios' || a.os === 'android') && a.location && a.taskManager
}

/** Which optional readings this binary and OS can give; a row whose reading cannot exist is not drawn. */
export interface SensorSupport {
  readonly wifiName: boolean
  readonly steps: boolean
  readonly barometer: boolean
  readonly ambientLight: boolean
  readonly freeStorage: boolean
}

export function sensorSupportOn(a: NativeAvailability): SensorSupport {
  return {
    wifiName: a.netInfo,
    // steps: the pedometer's day count exists on iOS only
    steps: a.sensors && a.os === 'ios',
    barometer: a.sensors,
    // the light sensor exists on Android only
    ambientLight: a.sensors && a.os === 'android',
    freeStorage: true,
  }
}

let cached: NativeAvailability | null = null

export function nativeAvailability(): NativeAvailability {
  cached ??= readNativeAvailability()
  return cached
}

export function personalDeviceSupported(): boolean {
  return personalDeviceSupportedOn(nativeAvailability())
}

export function sensorSupport(): SensorSupport {
  return sensorSupportOn(nativeAvailability())
}
