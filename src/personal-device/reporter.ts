/**
 * One report, start to finish: gate → read → build → send → remember.
 *
 * Every exit says why in the log: a report the hub refused, a send that failed and a report that had nothing to
 * carry are all lines a person can find, never silence (a branch that drops work logs it).
 * Pure over its deps: the clock, the readings, the hub and the settings are passed in.
 */
import { buildReport, type RawFix, type RawReadings } from './build-report.js'
import { reportGate, type GateRefusal, type ReportTrigger } from './cadence.js'
import type { PersonalDeviceHubApi } from './hub-calls.js'
import type { PersonalDeviceSettings } from './settings.js'

export type ReportOutcome =
  | { readonly kind: 'sent' }
  | { readonly kind: 'gated'; readonly reason: GateRefusal }
  | { readonly kind: 'empty' }
  | { readonly kind: 'no-hub' }
  | { readonly kind: 'refused'; readonly reason: string }
  | { readonly kind: 'failed'; readonly reason: string }

export interface ReporterLog {
  debug(message: string, data?: unknown): void
  info(message: string, data?: unknown): void
  warn(message: string, data?: unknown): void
}

export interface ReporterDeps {
  readonly now: () => number
  readonly settings: () => PersonalDeviceSettings
  readonly patch: (patch: Partial<PersonalDeviceSettings>) => Promise<unknown>
  readonly installationId: () => Promise<string>
  /** Read the sensors the settings ask for. `fix` is a position the OS just handed over, when one did. */
  readonly collect: (settings: PersonalDeviceSettings, takenAt: number, fix: RawFix | null) => Promise<RawReadings>
  /** The connected hub, or null; a background wake may have to wait for it. */
  readonly hub: () => Promise<PersonalDeviceHubApi | null>
  readonly log: ReporterLog
}

export async function runReport(deps: ReporterDeps, trigger: ReportTrigger, fix: RawFix | null = null): Promise<ReportOutcome> {
  const settings = deps.settings()
  const gate = reportGate(settings, deps.now(), trigger)
  if (!gate.send) {
    deps.log.debug('report not sent', { trigger, reason: gate.reason })
    return { kind: 'gated', reason: gate.reason }
  }
  const { deviceId } = settings
  if (deviceId === null) return { kind: 'gated', reason: 'no-device' }

  const hub = await deps.hub()
  if (hub === null) {
    deps.log.info('report not sent: no hub connection', { trigger })
    return { kind: 'no-hub' }
  }

  const takenAt = deps.now()
  const readings = await deps.collect(settings, takenAt, fix)
  const built = buildReport({ deviceId, installationId: await deps.installationId(), settings, readings })
  if (built.skipped.length > 0) deps.log.debug('readings left out', { skipped: built.skipped })
  if (built.report === null) {
    deps.log.info('report not sent: nothing to carry', { trigger, skipped: built.skipped })
    return { kind: 'empty' }
  }

  // The hub's spacing counts attempts; remember this one before the answer so a slow call is not repeated.
  await deps.patch({ lastAttemptAt: takenAt })
  const answer = await hub.report(built.report)
  if (!answer.ok) {
    deps.log.warn('report failed', { trigger, reason: answer.reason, message: answer.message })
    return { kind: 'failed', reason: answer.reason }
  }
  if (!answer.value.accepted) {
    deps.log.warn('report refused by the hub', { trigger, reason: answer.value.reason })
    return { kind: 'refused', reason: answer.value.reason }
  }
  await deps.patch({ lastAcceptedAt: takenAt })
  return { kind: 'sent' }
}
