/**
 * Wires the reporter to this app: the settings of the active hub, the connected hub's client, the sensors, the
 * background location delivery and the foreground lifecycle.
 *
 * Reports ride on position updates (the OS wakes the app on a significant movement) and on the app coming to the
 * foreground. A background wake that finds no hub connection waits a short while for one and then logs the drop.
 */
import { AppState } from 'react-native'
import { createPersonalDeviceIdentity } from '../notifications/registration/device-identity.js'
import { createHubPushApi } from '../notifications/registration/hub-push-calls.js'
import { getBoundHubClient, getBoundHubServerId } from '../notifications/registration/runtime.js'
import { log } from '../lib/logger.js'
import { useServerScopeStore } from '../store/server-scope.js'
import type { RawFix } from './build-report.js'
import { reportGate, isPaused, type ReportTrigger } from './cadence.js'
import { createPersonalDeviceHubApi, type PersonalDeviceHubApi } from './hub-calls.js'
import { PERSONAL_DEVICE_TASK } from './task.js'
import { readLocationSnapshot } from './location-permission.js'
import { canReadLocationInBackground } from './permission-state.js'
import { loadLocationNext, personalDeviceSupported } from './native.js'
import { collectReadings } from './readings.js'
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

/** A background wake: bind the hub whose settings apply (the one on screen, else the last one used), then report. */
export async function handleBackgroundFix(fix: RawFix): Promise<void> {
  const serverId = useServerScopeStore.getState().serverId ?? (await readActiveHubPointer())
  if (serverId === null) {
    log.info('personal-device', 'position not reported: no hub known on this phone')
    return
  }
  await loadPersonalDeviceSettings(serverId)
  const bound = getBoundHubServerId()
  if (getBoundHubClient() !== null && !boundHubMatches(bound, serverId)) {
    // Another hub is connected than the one these settings belong to: the position is dropped, not redirected.
    log.warn('personal-device', 'position not reported: the connected hub is not the one these settings belong to', { settingsHub: serverId, connectedHub: bound })
    return
  }
  await reportNow('location-update', fix)
}

/**
 * Start or stop the background position delivery to match the settings and the permission. Called after any change
 * of either, and on every foreground.
 */
export async function syncBackgroundDelivery(): Promise<'running' | 'stopped'> {
  const next = loadLocationNext()
  if (next === null || !personalDeviceSupported()) return 'stopped'
  const handle = new next.LocationUpdatesHandle(PERSONAL_DEVICE_TASK)
  const settings = usePersonalDeviceStore.getState().settings
  const snapshot = await readLocationSnapshot()
  const wanted =
    settings.enabled &&
    settings.location &&
    settings.deviceId !== null &&
    !isPaused(settings, Date.now()) &&
    canReadLocationInBackground(snapshot)
  try {
    const running = await handle.hasStarted()
    if (wanted && !running) await handle.withProfile(next.LocationProfile.DEFAULT).start()
    if (!wanted && running) await handle.stop()
    return wanted ? 'running' : 'stopped'
  } catch (error: unknown) {
    log.warn('personal-device', 'background position delivery could not be changed', {
      wanted,
      error: error instanceof Error ? error.message : String(error),
    })
    return 'stopped'
  }
}

/** Foreground: read the settings of the hub on screen, line the delivery up and send a fresh report. */
export async function onForeground(serverId: string): Promise<void> {
  if (!personalDeviceSupported()) return
  const settings = await loadPersonalDeviceSettings(serverId)
  if (!settings.enabled || settings.deviceId === null) return
  await syncBackgroundDelivery()
  if (reportGate(settings, Date.now(), 'foreground').send) await reportNow('foreground')
}
