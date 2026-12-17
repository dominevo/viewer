/**
 * Wires the reporter to this app: the settings of the active hub, the connected hub's client, the sensors, the
 * background delivery and the foreground lifecycle.
 *
 * Reports ride on the app coming to the foreground and, ONLY with the "Position with the app closed" switch on and
 * the OS "Always" grant, on two cheap background sources (planning#1120): movement updates and enter/exit monitoring of the hub's places (a geofence task, at most 20 regions):
 *  - iOS (binary with the `dominevo-significant-location` module): CLLocationManager significant-change monitoring,
 *    about 500 m, cell-tower based, no GPS; native code re-attaches at a background relaunch and queues the fix.
 *  - Android, and an iOS binary without that module: `LocationProfile.LOW_POWER` — network priority, 15 min interval,
 *    500 m minimum distance, deliveries may be batched up to 1 h. Never the continuous `DEFAULT` live updates.
 * A background wake that finds no hub connection waits a short while for one and then logs the drop.
 */
import { AppState } from 'react-native'
import { createPersonalDeviceIdentity } from '../notifications/registration/device-identity.js'
import { createHubPushApi } from '../notifications/registration/hub-push-calls.js'
import { getBoundHubClient, getBoundHubServerId } from '../notifications/registration/runtime.js'
import { log } from '../lib/logger.js'
import { useServerScopeStore } from '../store/server-scope.js'
import type { RawFix } from './build-report.js'
import { reportGate, type ReportTrigger } from './cadence.js'
import { createPersonalDeviceHubApi, type PersonalDeviceHubApi } from './hub-calls.js'
import { PERSONAL_DEVICE_REGION_TASK, PERSONAL_DEVICE_TASK } from './task.js'
import { readLocationSnapshot } from './location-permission.js'
import { planBackgroundDelivery, regionsFor, regionsKey, resolveBackgroundLocation, type MonitoredRegion, type Origin } from './background-location.js'
import { loadLocation, loadLocationNext, loadSignificantLocation, personalDeviceSupported } from './native.js'
import { collectReadings, readFix } from './readings.js'
import { runReport, type ReportOutcome, type ReporterDeps } from './reporter.js'
import {
  loadPersonalDeviceSettings,
  patchPersonalDeviceSettings,
  readActiveHubPointer,
  usePersonalDeviceStore,
} from './settings-store.js'
import type { RegistrationDeps } from './registration.js'

/** How long a background wake waits for the hub connection before it logs the drop. */
const HUB_WAIT_MS = 20_000
const HUB_POLL_MS = 500

const identity = createPersonalDeviceIdentity()

const reporterLog: ReporterDeps['log'] = {
  debug: (message, data) => log.debug('personal-device', message, data),
  info: (message, data) => log.info('personal-device', message, data),
  warn: (message, data) => log.warn('personal-device', message, data),
}

/** The bound hub is the one the settings belong to: a report is never sent to a different hub than its settings. */
export function boundHubMatches(boundServerId: string | null, settingsServerId: string | null): boolean {
  return boundServerId !== null && settingsServerId !== null && boundServerId === settingsServerId
}

function currentHubApi(): PersonalDeviceHubApi | null {
  const client = getBoundHubClient()
  if (client === null) return null
  return boundHubMatches(getBoundHubServerId(), usePersonalDeviceStore.getState().serverId) ? createPersonalDeviceHubApi(client) : null
}

/** The connected hub, waiting for it only when the app is not in the foreground (a background wake). */
async function hubForReport(): Promise<PersonalDeviceHubApi | null> {
  const now = currentHubApi()
  if (now !== null || AppState.currentState === 'active') return now
  const until = Date.now() + HUB_WAIT_MS
  while (Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, HUB_POLL_MS))
    const api = currentHubApi()
    if (api !== null) return api
  }
  return null
}

/** The registration deps the screens use: the hub client of the live connection, the shared identity. */
export function registrationDeps(): RegistrationDeps | null {
  const client = getBoundHubClient()
  if (client === null) return null
  return {
    hub: createPersonalDeviceHubApi(client),
    ensureDevice: (input) => createHubPushApi(client).ensureDevice(input),
    identity,
  }
}

const reporterDeps: ReporterDeps = {
  now: () => Date.now(),
  settings: () => usePersonalDeviceStore.getState().settings,
  patch: patchPersonalDeviceSettings,
  installationId: () => identity.installationId(),
  collect: collectReadings,
  hub: hubForReport,
  log: reporterLog,
}

let inFlight: Promise<ReportOutcome> | null = null

/** One report at a time: a position update and a foreground can arrive together. */
export function reportNow(trigger: ReportTrigger, fix: RawFix | null = null): Promise<ReportOutcome> {
  inFlight ??= runReport(reporterDeps, trigger, fix)
    .catch((error: unknown): ReportOutcome => {
      log.warn('personal-device', 'report threw', { error: error instanceof Error ? error.message : String(error) })
      return { kind: 'failed', reason: 'exception' }
    })
    .finally(() => {
      inFlight = null
    })
  return inFlight
}

/**
 * A background wake: bind the hub whose settings apply (the one on screen, else the last one used). False, with the
 * reason logged, when no report may go out.
 */
async function bindHubForWake(): Promise<boolean> {
  const serverId = useServerScopeStore.getState().serverId ?? (await readActiveHubPointer())
  if (serverId === null) {
    log.info('personal-device', 'position not reported: no hub known on this phone')
    return false
  }
  await loadPersonalDeviceSettings(serverId)
  const bound = getBoundHubServerId()
  if (getBoundHubClient() !== null && !boundHubMatches(bound, serverId)) {
    // Another hub is connected than the one these settings belong to: the position is dropped, not redirected.
    log.warn('personal-device', 'position not reported: the connected hub is not the one these settings belong to', { settingsHub: serverId, connectedHub: bound })
    return false
  }
  return true
}

export async function handleBackgroundFix(fix: RawFix): Promise<boolean> {
  if (!(await bindHubForWake())) return false
  const outcome = await reportNow('location-update', fix)
  // Settled unless the send itself broke: a gated or refused fix is not worth keeping.
  return outcome.kind !== 'failed' && outcome.kind !== 'no-hub'
}

/**
 * A place's circle was crossed. The report schema carries no enter/exit tag (the hub derives the place verdict from
 * the position), so the crossing is logged here and a FRESH position is sent: it is the one that proves the verdict.
 */
export async function handleRegionEvent(crossing: 'enter' | 'exit', placeId: string | null): Promise<void> {
  log.info('personal-device', 'place crossed', { crossing, placeId })
  if (!(await bindHubForWake())) return
  const outcome = await reportNow('region', await readFix(true))
  // A crossing that goes unreported is the one thing a place automation cannot recover from: say why.
  if (outcome.kind !== 'sent') log.info('personal-device', 'place crossing not reported', { crossing, placeId, outcome: outcome.kind, reason: outcome.kind === 'gated' || outcome.kind === 'refused' || outcome.kind === 'failed' ? outcome.reason : undefined })
}

/** Per process: the updates handle a previous build started ran the continuous profile; restart it once. */
let updatesVerified = false
/** The regions last handed to the OS in this process, as a key. */
let registeredRegions: string | null = null

async function syncUpdates(next: NonNullable<ReturnType<typeof loadLocationNext>>, wanted: boolean): Promise<void> {
  const handle = new next.LocationUpdatesHandle(PERSONAL_DEVICE_TASK)
  const running = await handle.hasStarted()
  if (running && (!wanted || !updatesVerified)) await handle.stop()
  if (wanted && (!running || !updatesVerified)) await handle.withProfile(next.LocationProfile.LOW_POWER).start()
  updatesVerified = true
}

async function syncSignificant(native: NonNullable<ReturnType<typeof loadSignificantLocation>>, wanted: boolean): Promise<void> {
  const on = await native.isMonitoring()
  if (wanted && !on) await native.start()
  if (!wanted && on) await native.stop()
}

async function nearOrigin(Location: NonNullable<ReturnType<typeof loadLocation>>): Promise<Origin | null> {
  const last = await Location.getLastKnownPositionAsync().catch(() => null)
  return last === null ? null : { latitude: last.coords.latitude, longitude: last.coords.longitude }
}

async function syncRegions(Location: NonNullable<ReturnType<typeof loadLocation>>, wanted: boolean): Promise<void> {
  const started = await Location.hasStartedGeofencingAsync(PERSONAL_DEVICE_REGION_TASK)
  if (!wanted) {
    if (started) await Location.stopGeofencingAsync(PERSONAL_DEVICE_REGION_TASK)
    registeredRegions = null
    return
  }
  const hub = currentHubApi()
  const places = hub === null ? null : await hub.places()
  if (places === null || !places.ok) {
    // Keep what is registered: a missing hub connection is not "the places are gone".
    log.info('personal-device', 'places not read, region monitoring left as it is', { reason: places === null ? 'no-hub' : places.reason, started })
    return
  }
  const { regions, dropped } = regionsFor(places.value, await nearOrigin(Location))
  if (dropped > 0) log.info('personal-device', 'more places than regions the phone can watch', { monitored: regions.length, dropped })
  await applyRegions(Location, regions, started)
}

async function applyRegions(Location: NonNullable<ReturnType<typeof loadLocation>>, regions: readonly MonitoredRegion[], started: boolean): Promise<void> {
  if (regions.length === 0) {
    if (started) await Location.stopGeofencingAsync(PERSONAL_DEVICE_REGION_TASK)
    registeredRegions = null
    return
  }
  const key = regionsKey(regions)
  if (started && key === registeredRegions) return
  await Location.startGeofencingAsync(PERSONAL_DEVICE_REGION_TASK, [...regions])
  registeredRegions = key
}

/**
 * Start or stop the background delivery to match the settings and the permission. Called after any change of
 * either, and on every foreground. With the switch off (the default) nothing runs while the app is closed.
 */
export async function syncBackgroundDelivery(): Promise<'running' | 'stopped'> {
  const next = loadLocationNext()
  const Location = loadLocation()
  if (next === null || Location === null || !personalDeviceSupported()) return 'stopped'
  const plan = planBackgroundDelivery(usePersonalDeviceStore.getState().settings, await readLocationSnapshot(), Date.now())
  try {
    // iOS with the native monitor: significant-change delivery replaces the low-power updates (never both).
    const significant = loadSignificantLocation()
    await syncUpdates(next, significant === null && plan.updates)
    if (significant !== null) await syncSignificant(significant, plan.updates)
  } catch (error: unknown) {
    log.warn('personal-device', 'background position delivery could not be changed', { wanted: plan.updates, error: error instanceof Error ? error.message : String(error) })
    return 'stopped'
  }
  try {
    await syncRegions(Location, plan.regions)
  } catch (error: unknown) {
    log.warn('personal-device', 'place monitoring could not be changed', { wanted: plan.regions, error: error instanceof Error ? error.message : String(error) })
  }
  return plan.updates ? 'running' : 'stopped'
}

/** A document from before the switch existed gets its value once: ON only where "Always" was already reporting. */
async function migrateBackgroundLocation(): Promise<void> {
  const settings = usePersonalDeviceStore.getState().settings
  const resolved = resolveBackgroundLocation(settings, await readLocationSnapshot())
  if (resolved !== null && settings.backgroundLocation === null) {
    log.info('personal-device', 'position with the app closed decided for an older install', { on: resolved })
    await patchPersonalDeviceSettings({ backgroundLocation: resolved })
  }
}

/** Foreground: read the settings of the hub on screen, line the delivery up and send a fresh report. */
export async function onForeground(serverId: string): Promise<void> {
  if (!personalDeviceSupported()) return
  const settings = await loadPersonalDeviceSettings(serverId)
  await migrateBackgroundLocation()
  if (!settings.enabled || settings.deviceId === null) return
  await syncBackgroundDelivery()
  if (reportGate(settings, Date.now(), 'foreground').send) await reportNow('foreground')
}
