/**
 * One report, start to finish: gate → hub → read → keep on disk → build → send → remember.
 *
 * Every exit says why in the log: a report the hub refused, a send that failed and a report that had nothing to
 * carry are all lines a person can find, never silence (a branch that drops work logs it).
 *
 * A position leaves the disk only when the hub ACCEPTED a report that carried it (planning#1317). Any other answer, or
 * none, keeps it; the one exception is a fix the hub refused as malformed on its own.
 * Pure over its deps: the clock, the readings, the hub, the trail and the settings are passed in.
 */
import { buildFixReport, buildReport, type RawReadings } from './build-report.js'
import { reportGate, type GateRefusal, type ReportTrigger } from './cadence.js'
import { isCurrent, toPersonalFix, type PersonalFix } from './fix.js'
import type { PersonalDeviceHubApi, ReportFailureReason, ReportInput } from './hub-calls.js'
import type { PositionAccess } from './position-access.js'
import type { PersonalDeviceSettings } from './settings.js'
import { isSingledOut, nextBatch, type TrailBatch } from './trail.js'
import type { TrailPort } from './trail-store.js'

export type ReportOutcome =
  /** `left`: fixes still on disk. `carried`: fixes in this report. `longestWaitMs`: age of the oldest of them. */
  | { readonly kind: 'sent'; readonly left: number; readonly carried: number; readonly longestWaitMs: number }
  /** `hub-changed`: the settings of another hub were loaded meanwhile; this report belongs to none of them. */
  | { readonly kind: 'gated'; readonly reason: GateRefusal | 'hub-changed' }
  | { readonly kind: 'empty' }
  | { readonly kind: 'no-hub' }
  /** The hub answered that it did not take the report: everything is kept. */
  | { readonly kind: 'refused'; readonly reason: string }
  /** The hub refused a batch as malformed: a smaller one goes next, `dropped` fixes were deleted. */
  | { readonly kind: 'split'; readonly dropped: number }
  /** The registration was another person's or another installation's; this phone has its own now. */
  | { readonly kind: 'registered-again' }
  | { readonly kind: 'failed'; readonly reason: ReportFailureReason | 'exception'; readonly retry: boolean }

export interface ReporterLog {
  debug(message: string, data?: unknown): void
  info(message: string, data?: unknown): void
  warn(message: string, data?: unknown): void
}

export interface ReporterDeps {
  readonly now: () => number
  /** The settings this report belongs to; null once another hub's settings are loaded. */
  readonly settings: () => PersonalDeviceSettings | null
  readonly patch: (patch: Partial<PersonalDeviceSettings>) => Promise<unknown>
  readonly installationId: () => Promise<string>
  /** Read the sensors the settings ask for; the position only when `wantPosition`. */
  readonly collect: (settings: PersonalDeviceSettings, takenAt: number, wantPosition: boolean) => Promise<RawReadings>
  readonly positionAccess: (settings: PersonalDeviceSettings) => Promise<PositionAccess | null>
  /** The connected hub, or null; a wake may have to wait for it. */
  readonly hub: () => Promise<PersonalDeviceHubApi | null>
  readonly trail: (deviceId: number) => TrailPort
  /** Register this phone again; the hub's id for it, or null when that failed. */
  readonly register: (settings: PersonalDeviceSettings) => Promise<number | null>
  readonly log: ReporterLog
}

interface Ready {
  readonly settings: PersonalDeviceSettings
  readonly deviceId: number
}

function ready(deps: ReporterDeps, trigger: ReportTrigger): Ready | ReportOutcome {
  const settings = deps.settings()
  if (settings === null) return { kind: 'gated', reason: 'hub-changed' }
  const gate = reportGate(settings, deps.now(), trigger)
  if (!gate.send) return { kind: 'gated', reason: gate.reason }
  return settings.deviceId === null ? { kind: 'gated', reason: 'no-device' } : { settings, deviceId: settings.deviceId }
}

/** Reads the sensors and writes a fresh position to disk BEFORE anything is sent. */
async function readSensors(deps: ReporterDeps, trail: TrailPort, trigger: ReportTrigger, settings: PersonalDeviceSettings): Promise<RawReadings> {
  const takenAt = deps.now()
  const newest = (await trail.read()).fixes.at(-1)
  // The fix that woke the app is on disk already: where the phone is now needs no second reading.
  const known = (trigger === 'location-update' || trigger === 'region') && newest !== undefined && isCurrent(newest, takenAt)
  const readings = await deps.collect(settings, takenAt, settings.location && trigger !== 'rest-of-trail' && !known)
  if (readings.location === null || readings.location === undefined) return readings
  const fresh = toPersonalFix(readings.location, deps.now())
  if (fresh === null || !isCurrent(fresh, deps.now())) {
    deps.log.debug('position left out', { reason: fresh === null ? 'invalid' : 'stale' })
    return readings
  }
  await keep(deps, trail, fresh)
  return readings
}

async function keep(deps: ReporterDeps, trail: TrailPort, fix: PersonalFix): Promise<void> {
  try {
    await trail.add([fix])
  } catch (error: unknown) {
    // It is still in memory and goes with this report.
    deps.log.warn('position not saved on the phone', { error: error instanceof Error ? error.message : String(error) })
  }
}

export async function runReport(deps: ReporterDeps, trigger: ReportTrigger): Promise<ReportOutcome> {
  const first = ready(deps, trigger)
  if ('kind' in first) {
    deps.log.debug('report not sent', { trigger, outcome: first })
    return first
  }
  const hub = await deps.hub()
  if (hub === null) {
    deps.log.info('report not sent: no hub connection', { trigger })
    return { kind: 'no-hub' }
  }
  // Waiting for the hub took time: a switch may have been turned off, or another hub opened.
  const now = ready(deps, trigger)
  if ('kind' in now) return now
  const { settings, deviceId } = now

  const trail = deps.trail(deviceId)
  const readings = await readSensors(deps, trail, trigger, settings)
  const batch: TrailBatch = settings.location ? nextBatch(await trail.read()) : { fixes: [], alone: false }
  const report = await compose(deps, now, readings, batch)
  if (report === null) {
    deps.log.info('report not sent: nothing to carry', { trigger })
    return { kind: 'empty' }
  }

  // Remember the attempt before the answer so a slow call is not repeated.
  const sentAt = deps.now()
  await deps.patch({ lastAttemptAt: sentAt })
  const answer = await hub.report(report)
  if (!answer.ok) return notTaken(deps, trigger, now, trail, batch, answer.reason)
  if (!answer.value.accepted) {
    const { reason } = answer.value
    const line = { trigger, reason }
    if (reason === 'too-soon') deps.log.info('report refused by the hub', line)
    else deps.log.warn('report refused by the hub', line)
    return { kind: 'refused', reason }
  }
  // The hub counts its spacing from the moment it accepted.
  await deps.patch({ lastAcceptedAt: deps.now() })
  const left = settings.location ? (await trail.accepted(batch)).fixes.length : 0
  const oldest = batch.fixes[0]
  return { kind: 'sent', left, carried: batch.fixes.length, longestWaitMs: oldest === undefined ? 0 : Math.max(0, sentAt - oldest.fixAt) }
}

async function compose(deps: ReporterDeps, { settings, deviceId }: Ready, readings: RawReadings, batch: TrailBatch): Promise<ReportInput | null> {
  const installationId = await deps.installationId()
  if (batch.alone) return buildFixReport({ deviceId, installationId, at: readings.takenAt, locations: batch.fixes })
  const access = await deps.positionAccess(settings)
  const built = buildReport({ deviceId, installationId, settings, readings, locations: batch.fixes, access })
  if (built.skipped.length > 0) deps.log.debug('readings left out', { skipped: built.skipped })
  return built.report
}

/** The call failed. Nothing is deleted, except the one fix the hub refused as malformed on its own. */
async function notTaken(
  deps: ReporterDeps,
  trigger: ReportTrigger,
  { settings, deviceId }: Ready,
  trail: TrailPort,
  batch: TrailBatch,
  reason: ReportFailureReason,
): Promise<ReportOutcome> {
  // No connection is ordinary away from home; it is counted (`delivery-tally.ts`), not warned about each time.
  if (reason === 'unreachable') deps.log.info('report failed', { trigger, reason })
  else deps.log.warn('report failed', { trigger, reason, fixes: batch.fixes.length })

  if (reason === 'invalid' && batch.fixes.length > 0) {
    const singledOut = isSingledOut(batch)
    await trail.refused(batch)
    return { kind: 'split', dropped: singledOut ? 1 : 0 }
  }
  if (reason === 'not-mine') {
    const id = await deps.register(settings)
    if (id !== null && id !== deviceId) {
      // The trail was taken under the old registration, maybe by another person: the first read under the new id
      // deletes it (`trail-store.ts`).
      await deps.patch({ deviceId: id })
      await deps.trail(id).read()
      deps.log.warn('registered again: the positions of the old registration are deleted, not sent', { deviceId: id })
      return { kind: 'registered-again' }
    }
  }
  return { kind: 'failed', reason, retry: reason === 'unreachable' || reason === 'rejected' }
}
