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
 * accepted a report that carried it (planning#1317): what could not be sent goes with the next wake that can, or when
 * the app is opened.
 *
 * With the app closed a report is a request of its own (`direct-report.ts`): the socket of the connection is closed in
 * the background, and waiting for it is what used to end every such wake. The open app reports over its connection, and
 * so does a hub known only by http, or one that none of its https addresses reaches from here. One loop runs them all, so the two never carry the same positions at one time.
 */
import { AppState } from 'react-native'
import { createPersonalDeviceIdentity } from '../notifications/registration/device-identity.js'
import { createHubPushApi } from '../notifications/registration/hub-push-calls.js'
import { defaultDeviceName } from '../device-cert/runtime.js'
import { getBoundHubClient, getBoundHubServerId } from '../notifications/registration/runtime.js'
import { isQueryDeadlineError, withQueryDeadline } from '../data/query-deadline.js'
import { classifyPresence } from '../connection/background-suspend.js'
import { log } from '../lib/logger.js'
import { useServerScopeStore } from '../store/server-scope.js'
import { isPaused, reportGate, spacingWaitMs, type ReportTrigger } from './cadence.js'
import { countCrossing, countDropped, countFixes, countReport } from './delivery-log.js'
import { toPersonalFix, type RawFix } from './fix.js'
import { holdFixes, takeHeldFixes } from './held-fixes.js'
import { directReports } from './direct-hub.js'
import type { DirectHub, StretchOptions } from './direct-report.js'
import { createPersonalDeviceHubApi, REPORT_DEADLINE_MS, type HubPlace, type PersonalDeviceHubApi, type ReportInput, type ReportPort, type ReportResult } from './hub-calls.js'
import { readLocationSnapshot } from './location-permission.js'
import { planBackgroundDelivery, resolveBackgroundLocation } from './background-location.js'
import { deliveredSince } from './delivery-owner.js'
import { lineUpDelivery, type DeliveryState, type HubDeliveryPlan } from './delivery-sync.js'
import { createEnvelopeRecord } from './envelope-proof.js'
import { personalDeviceSupported } from './native.js'
import { positionAccessOf } from './position-access.js'
import { collectReadings, readFix } from './readings.js'
import { createReportLoop } from './report-loop.js'
import { runReport, type ReportOutcome, type ReporterDeps } from './reporter.js'
import {
  loadedSettingsOf,
  loadPersonalDeviceSettings,
  patchPersonalDeviceSettings,
  readActiveHubPointer,
  settingsEpoch,
  usePersonalDeviceStore,
} from './settings-store.js'
import { registerThisDevice, type RegistrationDeps } from './registration.js'
import type { PersonalDeviceSettings } from './settings.js'
import { forgetTrail, trailFor, type TrailPort } from './trail-store.js'

/** How long a report waits for the hub connection; a wake, and an app just opened, start without one. */
const HUB_WAIT_MS = 20_000
const HUB_POLL_MS = 500
/** How long the report of an app just opened waits for the background delivery to be lined up. */
const SYNC_WAIT_MS = 10_000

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

/** The socket is closed only here: behind a notification shade or a call (`inactive`) the connection still works. */
function appClosed(): boolean {
  return classifyPresence(AppState.currentState ?? 'unknown') === 'background'
}

/** What the wake under way opened before its position was read, for the first report that follows. */
let opened: { readonly serverId: string; readonly epoch: number; readonly hub: DirectHub } | null = null

function takeOpened(serverId: string): DirectHub | null {
  const kept = opened
  opened = null
  return kept !== null && kept.serverId === serverId && kept.hub.usable() ? kept.hub : null
}

/** The hub was left since `opened` began, and whoever left it is not gone from this phone yet. */
function openedIsStopped(serverId: string, epoch: number): boolean {
  return opened !== null && opened.serverId === serverId && opened.epoch === epoch && opened.hub.stopped()
}

async function openDirect(serverId: string, startedAt: number, options?: StretchOptions): Promise<DirectHub | null> {
  try {
    return await directReports.open(serverId, startedAt, options)
  } catch (error: unknown) {
    log.warn('personal-device', 'the addresses of the hub could not be read', { error: errorText(error) })
    return null
  }
}

/** Starts looking for the hub at the moment of the wake. `false` = this report needs the connection. */
async function openForWake(serverId: string, startedAt: number): Promise<boolean> {
  if (!appClosed()) return false
  // The hub was left while this wake read its position: the report finds that out (`leaving`).
  const epoch = settingsEpoch(serverId)
  if (openedIsStopped(serverId, epoch)) return true
  const hub = takeOpened(serverId) ?? (await openDirect(serverId, startedAt))
  if (hub === null) return false
  opened = { serverId, epoch, hub }
  return true
}

/** Per hub and person, what `directReports.stops` said when the loop under way first reported to it. */
let stopsInLoop = new Map<string, number>()

/** The hub is being left (its registration goes only after the hub was told): this loop sends nothing more for them. */
function leaving(serverId: string, epoch: number): boolean {
  if (openedIsStopped(serverId, epoch)) {
    opened = null
    return true
  }
  const stops = directReports.stops(serverId)
  const person = `${epoch}:${serverId}`
  const before = stopsInLoop.get(person) ?? stops
  stopsInLoop.set(person, before)
  return before !== stops
}

/** With the app closed a request of its own; else the connected hub. */
async function hubForReport(serverId: string, epoch: number): Promise<ReportPort | null> {
  if (leaving(serverId, epoch)) return null
  if (appClosed()) {
    // One that waited for the hub's spacing starts its seconds again: it runs only if the OS still lets it.
    const direct = takeOpened(serverId) ?? (await openDirect(serverId, Date.now(), { followUp: true }))
    if (direct !== null) return { report: (input) => reportDirect(direct, input, () => settingsSince(serverId, epoch) !== null) }
  }
  return connectedHub()
}

/** At home the https name may answer nobody while the connection finds the hub at its local address. */
async function reportDirect(direct: DirectHub, input: ReportInput, wanted: () => boolean): Promise<ReportResult> {
  const result = await direct.report(input)
  if (result.noAddress !== true) return result
  const hub = await connectedHub()
  // The person may have left while it was waited for.
  if (hub === null || direct.stopped() || !wanted()) return result
  log.info('personal-device', 'no https address of the hub answered: the report goes over the connection')
  return hub.report(input)
}

/** The connected hub, waiting for it a while. */
async function connectedHub(): Promise<PersonalDeviceHubApi | null> {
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

/**
 * The settings of `serverId` for work begun at `epoch`: null once another hub's are loaded (nothing of one hub is
 * written to another) and once the person signed out (nothing of theirs is written for the next one).
 */
function settingsSince(serverId: string, epoch: number): PersonalDeviceSettings | null {
  return settingsEpoch(serverId) === epoch ? loadedSettingsOf(serverId) : null
}

/** Bounded like a report: a call that never answers would hold the loop, and every later position, until a restart. */
async function registerAgain(serverId: string, settings: PersonalDeviceSettings): Promise<number | null> {
  if (appClosed()) {
    log.info('personal-device', 'registering again waits until the app is opened: the positions are kept')
    return null
  }
  const deps = boundHubMatches(getBoundHubServerId(), serverId) ? registrationDeps() : null
  if (deps === null) return null
  const name = settings.deviceName !== '' ? settings.deviceName : defaultDeviceName()
  try {
    const outcome = await withQueryDeadline(registerThisDevice(deps, name), 'personalDeviceApp.register', REPORT_DEADLINE_MS)
    if (outcome.kind === 'registered') return outcome.deviceId
    log.warn('personal-device', 'could not register again', { reason: outcome.reason })
  } catch (error: unknown) {
    log.warn('personal-device', 'could not register again', { reason: errorText(error) })
  }
  return null
}

/** What the reports of the running loop taught about the report itself (`envelope-proof.ts`). */
let envelope = createEnvelopeRecord()

function reporterDepsFor(serverId: string, epoch: number): ReporterDeps {
  return {
    now: () => Date.now(),
    settings: () => settingsSince(serverId, epoch),
    patch: async (patch) => {
      if (settingsSince(serverId, epoch) !== null) await patchPersonalDeviceSettings(patch)
    },
    envelope,
    installationId: () => identity.installationId(),
    collect: collectReadings,
    positionAccess: async (settings) => positionAccessOf(settings, await readLocationSnapshot()),
    hub: () => hubForReport(serverId, epoch),
    trail: (deviceId) => trailOn(serverId, deviceId),
    register: (settings) => registerAgain(serverId, settings),
    log: reporterLog,
  }
}

async function reportOnce(trigger: ReportTrigger): Promise<ReportOutcome> {
  const { serverId, settings, loaded } = usePersonalDeviceStore.getState()
  if (serverId === null) return { kind: 'gated', reason: 'no-device' }
  if (!loaded) return { kind: 'gated', reason: 'settings-unknown' }
  const epoch = settingsEpoch(serverId)
  const outcome = await runReport(reporterDepsFor(serverId, epoch), trigger).catch((error: unknown): ReportOutcome => {
    log.warn('personal-device', 'report threw', { error: errorText(error) })
    return { kind: 'failed', reason: 'exception', retry: false }
  })
  if (settingsEpoch(serverId) === epoch) await countReport(serverId, settings.deviceId, outcome)
  return outcome
}

/** Positions of the hub on screen are waiting on disk. */
async function trailWaiting(): Promise<boolean> {
  const { serverId, settings, loaded } = usePersonalDeviceStore.getState()
  if (serverId === null || !loaded || settings.deviceId === null || !settings.enabled || !settings.location) return false
  return (await trailOn(serverId, settings.deviceId).read()).fixes.length > 0
}

const requestReport = createReportLoop({
  begin: () => {
    envelope = createEnvelopeRecord()
    stopsInLoop = new Map()
  },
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

/** The hub a wake works for: the one on screen, else the last one used. */
async function serverOfWake(): Promise<string | null> {
  const serverId = useServerScopeStore.getState().serverId ?? (await readActiveHubPointer())
  if (serverId === null) log.info('personal-device', 'position not kept: no hub known on this phone')
  return serverId
}

/** The same, null when its settings are not known. */
async function hubOfWake(): Promise<string | null> {
  const serverId = await serverOfWake()
  if (serverId === null) return null
  // A failed read is logged there, and read again by the next wake.
  return (await loadPersonalDeviceSettings(serverId)) === null ? null : serverId
}

/** From when on the delivered positions are this hub's (`delivery-owner.ts`); null = the phone could not say. */
async function ownDeliverySince(serverId: string): Promise<number | null> {
  try {
    return await deliveredSince(serverId)
  } catch (error: unknown) {
    log.warn('personal-device', 'not known for which hub the position was taken: it is held', { error: errorText(error) })
    return null
  }
}

/**
 * Write the positions to the trail of the hub they belong to, before any attempt to send. `true` = done with them:
 * on disk, or not wanted (reporting off or paused, not a position, taken for another hub or for nobody). `false` =
 * the caller keeps its own copy: not written, or not known whether they are wanted. After a sign-out nothing is
 * wanted; an EXPIRED session keeps the settings, so the positions go on being kept for the same person.
 *
 * While the settings cannot be read the positions are also held in memory (`held-fixes.ts`), because a live one has no
 * other copy, and are added by the next call that can read them. A process the OS ends before that still loses them.
 */
export async function keepFixes(raw: readonly RawFix[]): Promise<boolean> {
  const serverId = await serverOfWake()
  if (serverId === null) return false
  const epoch = settingsEpoch(serverId)
  const settings = await loadPersonalDeviceSettings(serverId)
  const since = await ownDeliverySince(serverId)
  // The person signed out meanwhile: their positions are not the next one's.
  if (settingsEpoch(serverId) !== epoch) return true
  if (settings === null || since === null) {
    holdFixes({ serverId, epoch, deviceId: null }, raw)
    return false
  }
  const held = takeHeldFixes({ serverId, epoch, deviceId: settings.deviceId })
  const now = Date.now()
  if (!settings.enabled || !settings.location || settings.deviceId === null || isPaused(settings, now)) return true
  // Held ones were not judged when they arrived: a pause that has ended since still covers those taken during it.
  const arrived = [...held.filter((fix) => fix.timestamp >= (settings.pausedUntil ?? 0)), ...raw]
  const wanted = arrived.filter((fix) => fix.timestamp >= since)
  if (wanted.length < arrived.length) {
    log.info('personal-device', 'positions dropped: they were not taken for this hub', { settingsHub: serverId, count: arrived.length - wanted.length })
  }
  const fixes = wanted.flatMap((fix) => toPersonalFix(fix, now) ?? [])
  if (fixes.length === 0) return true
  try {
    await trailOn(serverId, settings.deviceId).add(fixes)
  } catch (error: unknown) {
    log.warn('personal-device', 'position not saved on the phone', { error: errorText(error) })
    holdFixes({ serverId, epoch, deviceId: settings.deviceId }, wanted)
    return false
  }
  if (settingsEpoch(serverId) === epoch) await countFixes(serverId, fixes.length)
  return true
}

/** Report for the hub of this wake, unless another one is connected: the positions then wait for their own hub. */
async function reportForWake(trigger: 'location-update' | 'region', startedAt: number): Promise<ReportOutcome> {
  const serverId = await hubOfWake()
  if (serverId === null) return { kind: 'gated', reason: 'no-device' }
  if (await openForWake(serverId, startedAt)) return reportNow(trigger)
  const bound = getBoundHubServerId()
  if (getBoundHubClient() !== null && !boundHubMatches(bound, serverId)) {
    log.warn('personal-device', 'position not reported yet: the connected hub is not the one these settings belong to', { settingsHub: serverId, connectedHub: bound })
    return { kind: 'gated', reason: 'hub-changed' }
  }
  return reportNow(trigger)
}

export async function sendTrail(startedAt: number = Date.now()): Promise<void> {
  await reportForWake('location-update', startedAt)
}

export async function handleBackgroundFix(fix: RawFix, startedAt: number = Date.now()): Promise<void> {
  await keepFixes([fix])
  await sendTrail(startedAt)
}

/**
 * How long a crossed place waits for its position. With the app closed the same few seconds must also carry the
 * report, so it gets half of them.
 */
const CROSSING_FIX_MS = { open: 8_000, closed: 4_000 } as const

let crossingRead: Promise<RawFix | null> | null = null

/** One precise position for the places crossed together: leaving one and entering the next is one movement. */
function crossingFix(): Promise<RawFix | null> {
  crossingRead ??= readFix(true, { waitMs: appClosed() ? CROSSING_FIX_MS.closed : CROSSING_FIX_MS.open })
    .catch((error: unknown) => {
      log.warn('personal-device', 'the position at a place crossing could not be read', { error: errorText(error) })
      return null
    })
    .finally(() => {
      crossingRead = null
    })
  return crossingRead
}

/**
 * A place's circle was crossed. The report schema carries no enter/exit tag (the hub derives the place verdict from
 * the position), so the crossing is logged here and a FRESH position is kept and sent: it proves the verdict.
 */
export async function handleRegionEvent(crossing: 'enter' | 'exit', placeId: string | null, startedAt: number = Date.now()): Promise<void> {
  log.info('personal-device', 'place crossed', { crossing, placeId })
  const serverId = await serverOfWake()
  if (serverId === null) return
  const settings = await loadPersonalDeviceSettings(serverId)
  // The OS may still deliver one after a sign-out: nothing is written about a person who left.
  if (settings !== null && (!settings.enabled || settings.deviceId === null)) {
    log.info('personal-device', 'place crossing ignored: this phone does not report')
    return
  }
  // Not known whether it is wanted: `keepFixes` holds its position until that can be read.
  if (settings === null) log.warn('personal-device', 'place crossed while the settings cannot be read: its position is held, not reported', { crossing })
  else {
    await countCrossing(serverId)
    // While the position is read, the hub is looked for.
    if (settings.location && !isPaused(settings, startedAt)) await openForWake(serverId, startedAt)
  }
  const fix = await crossingFix()
  if (fix !== null) await keepFixes([fix])
  else log.info('personal-device', 'place crossed without a fresh position', { crossing, placeId })
  const outcome = await reportForWake('region', startedAt)
  // A crossing that goes unreported is the one thing a place automation cannot recover from: say why.
  if (outcome.kind !== 'sent') log.info('personal-device', 'place crossing not reported', { crossing, placeId, outcome: outcome.kind, reason: 'reason' in outcome ? outcome.reason : undefined })
}

/** Reporting or the position switched off: positions not sent yet are not sent later either. */
async function forgetUnwantedTrail(): Promise<void> {
  const { serverId, settings, loaded } = usePersonalDeviceStore.getState()
  // Settings that could not be read are not "switched off".
  if (serverId === null || !loaded || (settings.enabled && settings.location)) return
  await forgetTrail(serverId).catch((error: unknown) => log.warn('personal-device', 'unsent positions could not be deleted', { error: errorText(error) }))
}

async function currentPlan(): Promise<HubDeliveryPlan | null> {
  const snapshot = await readLocationSnapshot()
  const { serverId, settings, loaded } = usePersonalDeviceStore.getState()
  return loaded && serverId !== null ? { ...planBackgroundDelivery(settings, snapshot, Date.now()), serverId } : null
}

async function hubPlaces(): Promise<readonly HubPlace[] | null> {
  const hub = currentHubApi()
  const places = hub === null ? null : await hub.places()
  if (places !== null && places.ok) return places.value
  // Keep what is registered: a missing hub connection is not "the places are gone".
  log.info('personal-device', 'places not read, region monitoring left as it is', { reason: places === null ? 'no-hub' : places.reason })
  return null
}

/**
 * Start or stop the background delivery to match the settings and the permission. Called after any change of
 * either, and on every foreground. With the switch off (the default) nothing runs while the app is closed.
 */
export async function syncBackgroundDelivery(): Promise<DeliveryState> {
  await forgetUnwantedTrail()
  return lineUpDelivery(currentPlan, hubPlaces)
}

/** A document from before the switch existed gets its value once: ON only where "Always" was already reporting. */
async function migrateBackgroundLocation(serverId: string, epoch: number, settings: PersonalDeviceSettings): Promise<void> {
  const resolved = resolveBackgroundLocation(settings, await readLocationSnapshot())
  if (resolved !== null && settings.backgroundLocation === null && settingsSince(serverId, epoch) !== null) {
    log.info('personal-device', 'position with the app closed decided for an older install', { on: resolved })
    await patchPersonalDeviceSettings({ backgroundLocation: resolved })
  }
}

/** Bounds the WAIT only: a native call that hangs keeps its turn, and nothing is taken for started or stopped. */
async function syncOrGoOn(): Promise<void> {
  try {
    await withQueryDeadline(syncBackgroundDelivery(), 'personalDevice.sync', SYNC_WAIT_MS)
  } catch (error: unknown) {
    if (!isQueryDeadlineError(error)) throw error
    log.warn('personal-device', 'the background delivery is still being lined up: reporting without waiting for it')
  }
}

/** Foreground: read the settings of the hub on screen, line the delivery up and send a fresh report. */
export async function onForeground(serverId: string): Promise<void> {
  if (!personalDeviceSupported()) return
  const settings = await loadPersonalDeviceSettings(serverId)
  // Unknown: nothing is started, stopped, sent or forgotten; the next foreground reads again.
  if (settings === null) return
  await migrateBackgroundLocation(serverId, settingsEpoch(serverId), settings)
  if (!settings.enabled || settings.deviceId === null) {
    await forgetUnwantedTrail()
    return
  }
  await syncOrGoOn()
  // Too soon for a fresh reading does not mean too soon for what could not be sent while the app was closed.
  if (reportGate(settings, Date.now(), 'foreground').send) await reportNow('foreground')
  else if (await trailWaiting()) await reportNow('location-update')
}
