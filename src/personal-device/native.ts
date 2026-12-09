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
export type NetworkModule = typeof import('expo-network')
export type SensorsModule = typeof import('expo-sensors')
export type BatteryModule = typeof import('expo-battery')
export type FileSystemModule = typeof import('expo-file-system')
export type NetInfoModule = typeof import('@react-native-community/netinfo')

/* eslint-disable @typescript-eslint/no-require-imports -- each is native-backed and may be absent from the binary */
export const loadLocation = (): LocationModule | null => optionalModule(() => require('expo-location'))
export const loadLocationNext = (): LocationNextModule | null => optionalModule(() => require('expo-location/next'))
export const loadTaskManager = (): TaskManagerModule | null => optionalModule(() => require('expo-task-manager'))
export const loadNetwork = (): NetworkModule | null => optionalModule(() => require('expo-network'))
export const loadSensors = (): SensorsModule | null => optionalModule(() => require('expo-sensors'))
export const loadBattery = (): BatteryModule | null => optionalModule(() => require('expo-battery'))
export const loadFileSystem = (): FileSystemModule | null => optionalModule(() => require('expo-file-system'))
export const loadNetInfo = (): NetInfoModule | null => optionalModule(() => require('@react-native-community/netinfo'))
/* eslint-enable @typescript-eslint/no-require-imports */

/** Which modules a binary has; each field is a plain boolean so the matrix is testable. */
export interface NativeAvailability {
  readonly os: string
  readonly location: boolean
  readonly taskManager: boolean
  readonly network: boolean
  readonly sensors: boolean
  readonly netInfo: boolean
}

export function readNativeAvailability(): NativeAvailability {
  return {
    os: Platform.OS,
    location: loadLocation() !== null && loadLocationNext() !== null,
    taskManager: loadTaskManager() !== null,
    network: loadNetwork() !== null,
    sensors: loadSensors() !== null,
    netInfo: loadNetInfo() !== null,
  }
}

/**
 * Is the feature on offer at all: a phone OS with the location and task modules in the binary. Web, desktop and
 * an older binary get no section, no first-run screen and no task.
 */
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
