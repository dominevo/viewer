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
 *
 * Every position is written to the trail on disk before anything else happens to it, and stays there until the hub
 * accepted a report that carried it (planning#1317): a wake that finds no hub connection waits a short while for one,
 * and what could not be sent goes with the next wake that can, or when the app is opened.
 */
import { createPersonalDeviceIdentity } from '../notifications/registration/device-identity.js'
import { createHubPushApi } from '../notifications/registration/hub-push-calls.js'
import { defaultDeviceName } from '../device-cert/runtime.js'
import { getBoundHubClient, getBoundHubServerId } from '../notifications/registration/runtime.js'
import { log } from '../lib/logger.js'
import { useServerScopeStore } from '../store/server-scope.js'
import { isPaused, reportGate, spacingWaitMs, type ReportTrigger } from './cadence.js'
import { countCrossing, countDropped, countFixes, countReport } from './delivery-log.js'
import { toPersonalFix, type RawFix } from './fix.js'
import { createPersonalDeviceHubApi, type PersonalDeviceHubApi } from './hub-calls.js'
import { PERSONAL_DEVICE_REGION_TASK, PERSONAL_DEVICE_TASK } from './task.js'
import { readLocationSnapshot } from './location-permission.js'
import { planBackgroundDelivery, regionsFor, regionsKey, resolveBackgroundLocation, type MonitoredRegion, type Origin } from './background-location.js'
import { loadLocation, loadLocationNext, loadSignificantLocation, personalDeviceSupported } from './native.js'
import { positionAccessOf } from './position-access.js'
import { collectReadings, readFix } from './readings.js'
import { createReportLoop } from './report-loop.js'
import { runReport, type ReportOutcome, type ReporterDeps } from './reporter.js'
import {
  loadPersonalDeviceSettings,
  patchPersonalDeviceSettings,
  readActiveHubPointer,
  usePersonalDeviceStore,
} from './settings-store.js'
import { registerThisDevice, type RegistrationDeps } from './registration.js'
import type { PersonalDeviceSettings } from './settings.js'
import { forgetTrail, trailFor, type TrailPort } from './trail-store.js'

/** How long a report waits for the hub connection; a wake, and an app just opened, start without one. */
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

/** The connected hub, waiting for it a while. */
async function hubForReport(): Promise<PersonalDeviceHubApi | null> {
  const now = currentHubApi()
  if (now !== null) return now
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

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function trailOn(serverId: string, deviceId: number): TrailPort {
  return trailFor(serverId, deviceId, (count) => void countDropped(serverId, count))
}

/** The settings of `serverId`, or null once another hub's are loaded: nothing of one hub is written to another. */
function settingsOf(serverId: string): PersonalDeviceSettings | null {
  const state = usePersonalDeviceStore.getState()
  return state.serverId === serverId ? state.settings : null
}

async function registerAgain(settings: PersonalDeviceSettings): Promise<number | null> {
  const deps = registrationDeps()
  if (deps === null) return null
  const outcome = await registerThisDevice(deps, settings.deviceName !== '' ? settings.deviceName : defaultDeviceName())
  if (outcome.kind === 'registered') return outcome.deviceId
  log.warn('personal-device', 'could not register again', { reason: outcome.reason })
  return null
}

function reporterDepsFor(serverId: string): ReporterDeps {
  return {
    now: () => Date.now(),
    settings: () => settingsOf(serverId),
    patch: async (patch) => {
      if (settingsOf(serverId) !== null) await patchPersonalDeviceSettings(patch)
    },
    installationId: () => identity.installationId(),
    collect: collectReadings,
    positionAccess: async (settings) => positionAccessOf(settings, await readLocationSnapshot()),
    hub: hubForReport,
    trail: (deviceId) => trailOn(serverId, deviceId),
    register: registerAgain,
    log: reporterLog,
  }
}

async function reportOnce(trigger: ReportTrigger): Promise<ReportOutcome> {
  const { serverId, settings } = usePersonalDeviceStore.getState()
  if (serverId === null) return { kind: 'gated', reason: 'no-device' }
  const outcome = await runReport(reporterDepsFor(serverId), trigger).catch((error: unknown): ReportOutcome => {
    log.warn('personal-device', 'report threw', { error: errorText(error) })
    return { kind: 'failed', reason: 'exception', retry: false }
  })
  await countReport(serverId, settings.deviceId, outcome)
  return outcome
}

/** Positions of the hub on screen are waiting on disk. */
async function trailWaiting(): Promise<boolean> {
  const { serverId, settings } = usePersonalDeviceStore.getState()
  if (serverId === null || settings.deviceId === null || !settings.enabled || !settings.location) return false
  return (await trailOn(serverId, settings.deviceId).read()).fixes.length > 0
}

const requestReport = createReportLoop({
  run: reportOnce,
  spacing: async () => {
    const wait = spacingWaitMs(usePersonalDeviceStore.getState().settings, Date.now())
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  },
  waiting: trailWaiting,
})

/** One report at a time; a position or a crossing that arrives during one leads to one more (`report-loop.ts`). */
export function reportNow(trigger: ReportTrigger): Promise<ReportOutcome> {
  return requestReport(trigger).catch((error: unknown): ReportOutcome => {
    log.warn('personal-device', 'report threw', { error: errorText(error) })
    return { kind: 'failed', reason: 'exception', retry: false }
  })
}

/** The hub a wake works for: the one on screen, else the last one used. Its settings are loaded. */
async function hubOfWake(): Promise<string | null> {
  const serverId = useServerScopeStore.getState().serverId ?? (await readActiveHubPointer())
  if (serverId === null) log.info('personal-device', 'position not kept: no hub known on this phone')
  else await loadPersonalDeviceSettings(serverId)
  return serverId
}

/**
 * Write the positions to the trail of the hub they belong to, before any attempt to send. `true` = done with them:
 * on disk, or not wanted (reporting off or paused, not a position). `false` = the caller keeps its own copy.
 */
export async function keepFixes(raw: readonly RawFix[]): Promise<boolean> {
  const serverId = await hubOfWake()
  if (serverId === null) return false
  const { settings } = usePersonalDeviceStore.getState()
  const now = Date.now()
  if (!settings.enabled || !settings.location || settings.deviceId === null || isPaused(settings, now)) return true
  const fixes = raw.flatMap((fix) => toPersonalFix(fix, now) ?? [])
  if (fixes.length === 0) return true
  try {
    await trailOn(serverId, settings.deviceId).add(fixes)
  } catch (error: unknown) {
    log.warn('personal-device', 'position not saved on the phone', { error: errorText(error) })
    return false
  }
  await countFixes(serverId, fixes.length)
  return true
}

/** Report for the hub of this wake, unless another one is connected: the positions then wait for their own hub. */
async function reportForWake(trigger: 'location-update' | 'region'): Promise<ReportOutcome> {
  const serverId = await hubOfWake()
  if (serverId === null) return { kind: 'gated', reason: 'no-device' }
  const bound = getBoundHubServerId()
  if (getBoundHubClient() !== null && !boundHubMatches(bound, serverId)) {
    log.warn('personal-device', 'position not reported yet: the connected hub is not the one these settings belong to', { settingsHub: serverId, connectedHub: bound })
    return { kind: 'gated', reason: 'hub-changed' }
  }
  return reportNow(trigger)
}

export async function sendTrail(): Promise<void> {
  await reportForWake('location-update')
}

export async function handleBackgroundFix(fix: RawFix): Promise<void> {
  await keepFixes([fix])
  await sendTrail()
}

/**
 * A place's circle was crossed. The report schema carries no enter/exit tag (the hub derives the place verdict from
 * the position), so the crossing is logged here and a FRESH position is kept and sent: it proves the verdict.
 */
export async function handleRegionEvent(crossing: 'enter' | 'exit', placeId: string | null): Promise<void> {
  log.info('personal-device', 'place crossed', { crossing, placeId })
  const serverId = await hubOfWake()
  if (serverId === null) return
  await countCrossing(serverId)
  const fix = await readFix(true)
  if (fix !== null) await keepFixes([fix])
  const outcome = await reportForWake('region')
  // A crossing that goes unreported is the one thing a place automation cannot recover from: say why.
  if (outcome.kind !== 'sent') log.info('personal-device', 'place crossing not reported', { crossing, placeId, outcome: outcome.kind, reason: 'reason' in outcome ? outcome.reason : undefined })
}

/** Reporting or the position switched off: positions not sent yet are not sent later either. */
async function forgetUnwantedTrail(): Promise<void> {
  const { serverId, settings } = usePersonalDeviceStore.getState()
  if (serverId === null || (settings.enabled && settings.location)) return
  await forgetTrail(serverId).catch((error: unknown) => log.warn('personal-device', 'unsent positions could not be deleted', { error: errorText(error) }))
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
  await forgetUnwantedTrail()
  if (next === null || Location === null || !personalDeviceSupported()) return 'stopped'
  const plan = planBackgroundDelivery(usePersonalDeviceStore.getState().settings, await readLocationSnapshot(), Date.now())
  try {
    // iOS with the native monitor: significant-change delivery replaces the low-power updates (never both).
    const significant = loadSignificantLocation()
    await syncUpdates(next, significant === null && plan.updates)
    if (significant !== null) await syncSignificant(significant, plan.updates)
  } catch (error: unknown) {
    log.warn('personal-device', 'background position delivery could not be changed', { wanted: plan.updates, error: errorText(error) })
    return 'stopped'
  }
  try {
    await syncRegions(Location, plan.regions)
  } catch (error: unknown) {
    log.warn('personal-device', 'place monitoring could not be changed', { wanted: plan.regions, error: errorText(error) })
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
  if (!settings.enabled || settings.deviceId === null) {
    await forgetUnwantedTrail()
    return
  }
  await syncBackgroundDelivery()
  // Too soon for a fresh reading does not mean too soon for what could not be sent while the app was closed.
  if (reportGate(settings, Date.now(), 'foreground').send) await reportNow('foreground')
  else if (await trailWaiting()) await reportNow('location-update')
}
