/**
 * Reads the sensors the operator switched on, once, at the moment the report is built.
 *
 * Every read is optional and fails soft: a module missing from the binary, a permission not granted or a sensor that
 * does not answer leaves that reading out (and says so at debug) — it never produces a stand-in value. Nothing here
 * asks for a permission; a reading whose permission is not already granted is skipped.
 */
import { AppState } from 'react-native'
import { log } from '../lib/logger.js'
import type { RawReadings } from './build-report.js'
import type { RawFix } from './fix.js'
import {
  loadBattery,
  loadFileSystem,
  loadLocation,
  loadNetInfo,
  loadNetwork,
  loadSensors,
  nativeAvailability,
} from './native.js'
import type { PersonalDeviceSettings } from './settings.js'

const SENSOR_WAIT_MS = 2_000
const FIX_WAIT_MS = 8_000
/** A cached position this young may stand in for a fresh read while the app is in the background. */
const LAST_KNOWN_MAX_AGE_MS = 2 * 60 * 1000
const LAST_KNOWN_WAIT_MS = 500

function soft<T>(what: string, run: () => Promise<T>): Promise<T | undefined> {
  return run().catch((error: unknown) => {
    log.debug('personal-device', `${what} could not be read`, { error: error instanceof Error ? error.message : String(error) })
    return undefined
  })
}

function withTimeout<T>(run: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), ms)
    run.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      () => {
        clearTimeout(timer)
        resolve(undefined)
      },
    )
  })
}

function fixFrom(position: { coords: { latitude: number; longitude: number; accuracy: number | null; heading: number | null; speed: number | null }; timestamp: number; mocked?: boolean }): RawFix {
  const { coords } = position
  return {
    latitude: coords.latitude,
    longitude: coords.longitude,
    accuracy: coords.accuracy,
    heading: coords.heading,
    speed: coords.speed,
    timestamp: position.timestamp,
    mocked: position.mocked,
  }
}

/** A precise read, and how long it may take. */
export interface PreciseRead {
  readonly waitMs: number
}

/**
 * A fresh fix when asked (foreground, or a background wake that needs the position NOW), else a young cached one with
 * its own time. `precise` is for a crossed place: near its edge an ordinary reading can fall on the wrong side.
 */
export async function readFix(foreground: boolean, precise?: PreciseRead): Promise<RawFix | null> {
  const Location = loadLocation()
  if (Location === null) return null
  const permission = await Location.getForegroundPermissionsAsync()
  if (!permission.granted) return null
  if (foreground) {
    const fresh = await withTimeout(Location.getCurrentPositionAsync({ accuracy: precise === undefined ? Location.Accuracy.Balanced : Location.Accuracy.High }), precise?.waitMs ?? FIX_WAIT_MS)
    if (fresh !== undefined) return fixFrom(fresh)
  }
  const lastKnown = Location.getLastKnownPositionAsync({ maxAge: LAST_KNOWN_MAX_AGE_MS })
  // A crossing has seconds in all: an answer that does not come must not hold its report up.
  const cached = precise === undefined ? await lastKnown : ((await withTimeout(lastKnown, LAST_KNOWN_WAIT_MS)) ?? null)
  return cached === null ? null : fixFrom(cached)
}

async function readBattery(): Promise<Pick<RawReadings, 'batteryLevel' | 'charging'>> {
  const Battery = loadBattery()
  if (Battery === null) return {}
  const [level, state] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()])
  if (state === Battery.BatteryState.UNKNOWN) return { batteryLevel: level }
  return { batteryLevel: level, charging: state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL }
}

async function readLink(wantSsid: boolean, locationGranted: boolean): Promise<Pick<RawReadings, 'linkType' | 'ssid'>> {
  const Network = loadNetwork()
  if (Network === null) return {}
  const state = await Network.getNetworkStateAsync()
  const T = Network.NetworkStateType
  const linkType = state.type === T.WIFI ? 'wifi' : state.type === T.CELLULAR ? 'cellular' : state.type === T.NONE ? 'none' : null
  if (linkType !== 'wifi' || !wantSsid || !locationGranted) return { linkType }
  // the Wi-Fi name is readable only with the location permission (and, on iOS, its entitlement)
  const NetInfo = loadNetInfo()
  const info = NetInfo === null ? undefined : await soft('wifi name', () => NetInfo.fetch('wifi'))
  const ssid = info !== undefined && info.type === 'wifi' ? info.details.ssid : null
  return { linkType, ssid }
}

async function readSteps(): Promise<number | undefined> {
  const Sensors = loadSensors()
  if (Sensors === null || nativeAvailability().os !== 'ios') return undefined
  const { Pedometer } = Sensors
  if (!(await Pedometer.isAvailableAsync())) return undefined
  // no prompt from a report: the permission was asked on the Sensors screen
  if (!(await Pedometer.getPermissionsAsync()).granted) return undefined
  const end = new Date()
  const start = new Date(end)
  start.setHours(0, 0, 0, 0)
  return (await Pedometer.getStepCountAsync(start, end)).steps
}

function firstReading<T>(subscribe: (onValue: (value: T) => void) => { remove: () => void }): Promise<T | undefined> {
  return new Promise((resolve) => {
    let done = false
    const subscription = subscribe((value) => {
      if (done) return
      done = true
      subscription.remove()
      resolve(value)
    })
    setTimeout(() => {
      if (done) return
      done = true
      subscription.remove()
      resolve(undefined)
    }, SENSOR_WAIT_MS)
  })
}

async function readPressure(): Promise<number | undefined> {
  const Sensors = loadSensors()
  if (Sensors === null || !(await Sensors.Barometer.isAvailableAsync())) return undefined
  return (await firstReading((onValue) => Sensors.Barometer.addListener((m) => onValue(m.pressure))))
}

async function readLux(): Promise<number | undefined> {
  const Sensors = loadSensors()
  if (Sensors === null || nativeAvailability().os !== 'android' || !(await Sensors.LightSensor.isAvailableAsync())) return undefined
  return await firstReading((onValue) => Sensors.LightSensor.addListener((m) => onValue(m.illuminance)))
}

async function readFreeStorage(): Promise<number | undefined> {
  const bytes = loadFileSystem()?.Paths.availableDiskSpace
  return typeof bytes === 'number' ? bytes : undefined
}

/**
 * `takenAt` is the moment the readings are gathered; the position is read only when `wantPosition` (a wake that came
 * with one has it on disk already) and keeps its own timestamp.
 */
export async function collectReadings(settings: PersonalDeviceSettings, takenAt: number, wantPosition: boolean): Promise<RawReadings> {
  const foreground = AppState.currentState === 'active'
  const locationGranted = (await soft('location permission', async () => (await loadLocation()?.getForegroundPermissionsAsync())?.granted === true)) ?? false
  const [position, battery, link, steps, pressure, lux, free] = await Promise.all([
    wantPosition ? soft('position', () => readFix(foreground)) : undefined,
    settings.battery ? soft('battery', readBattery) : undefined,
    settings.network ? soft('network', () => readLink(settings.location && settings.wifiName, locationGranted)) : undefined,
    settings.steps ? soft('steps', readSteps) : undefined,
    // foreground only: a sensor listener does not outlive the app's turn
    settings.barometer && foreground ? soft('barometer', readPressure) : undefined,
    settings.ambientLight && foreground ? soft('ambient light', readLux) : undefined,
    settings.freeStorage ? soft('free storage', readFreeStorage) : undefined,
  ])
  return {
    takenAt,
    location: position ?? null,
    ...battery,
    ...link,
    appState: foreground ? 'foreground' : 'background',
    steps,
    pressureHpa: pressure,
    lux,
    freeStorageBytes: free,
  }
}
