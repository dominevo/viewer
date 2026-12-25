/**
 * The hub's `personal-device-app` methods the reporting needs beyond push: list, adopt, report, unregister.
 *
 * Typed through the generated caps; every answer is still checked at the boundary. A failure keeps the reason
 * vocabulary of the push calls (`hubFailureReason`) so one place classifies a refusal.
 */
import { capMutateOrThrow, capQuery } from '../data/cap-query.js'
import type { CapOutput } from '../data/cap-types.js'
import { withQueryDeadline } from '../data/query-deadline.js'
import { codeOf, domainCodeOf, hubFailureReason } from '../notifications/registration/hub-push-calls.js'
import type { PushRegistrationFailureReason } from '../notifications/registration/provider.js'
import type { PersonalDeviceReport } from './build-report.js'

export type PersonalHubResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: PushRegistrationFailureReason; readonly message: string }

export type OwnDevice = CapOutput<'personalDeviceApp', 'listMine'>[number]
export type ReportInput = PersonalDeviceReport
export type ReportAnswer = { readonly accepted: true } | { readonly accepted: false; readonly reason: string }
/**
 * `invalid`: the whole call was refused as malformed, nothing of it applied. `not-mine`: the registration belongs to
 * another person or another installation. Every other reason may pass by itself.
 */
export type ReportFailureReason = PushRegistrationFailureReason | 'invalid' | 'not-mine'
export type ReportResult =
  | { readonly ok: true; readonly value: ReportAnswer }
  | { readonly ok: false; readonly reason: ReportFailureReason; readonly message: string }

/** The socket client never gives up by itself: away from home a report on a dead route would hold every later one. */
export const REPORT_DEADLINE_MS = 20_000

export type HubPlace = CapOutput<'places', 'list'>[number]

export interface PersonalDeviceHubApi {
  listMine(): Promise<PersonalHubResult<readonly OwnDevice[]>>
  adopt(deviceId: number, installationId: string): Promise<PersonalHubResult<number>>
  report(input: ReportInput): Promise<ReportResult>
  /** The hub's places (`places.list`, open to every signed-in user): the circles background monitoring watches. */
  places(): Promise<PersonalHubResult<readonly HubPlace[]>>
  /** A device that is already gone is removed: `ok`. */
  unregister(deviceId: number): Promise<PersonalHubResult<true>>
}

/** Whatever takes a report to the hub: the live connection, or a request of its own (`direct-report.ts`). */
export type ReportPort = Pick<PersonalDeviceHubApi, 'report'>

type Client = Record<string, unknown>

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function failure(error: unknown): { readonly ok: false; readonly reason: PushRegistrationFailureReason; readonly message: string } {
  return { ok: false, reason: hubFailureReason(error), message: messageOf(error) }
}

const NOT_MINE: ReadonlySet<string> = new Set(['personal-device.not-owner', 'personal-device.installation-mismatch'])

/** The hub's own code for a registration of another person or another installation. */
export function isNotMine(domainCode: string | null | undefined): boolean {
  return domainCode !== null && domainCode !== undefined && NOT_MINE.has(domainCode)
}

function reportFailureReason(error: unknown): ReportFailureReason {
  const domain = domainCodeOf(error)
  if (domain !== null) return isNotMine(domain) ? 'not-mine' : 'rejected'
  return codeOf(error) === 'BAD_REQUEST' ? 'invalid' : hubFailureReason(error)
}

const BAD_ANSWER = { ok: false, reason: 'rejected', message: 'the hub answered something unexpected' } as const // i18n-ok: log detail, never shown

function isOwnDevice(value: unknown): value is OwnDevice {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'deviceId') === 'number' &&
    typeof Reflect.get(value, 'installationId') === 'string' &&
    typeof Reflect.get(value, 'name') === 'string'
  )
}

function isHubPlace(value: unknown): value is HubPlace {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'id') === 'string' &&
    typeof Reflect.get(value, 'latitude') === 'number' &&
    typeof Reflect.get(value, 'longitude') === 'number' &&
    typeof Reflect.get(value, 'radiusM') === 'number'
  )
}

export function createPersonalDeviceHubApi(client: Client): PersonalDeviceHubApi {
  return {
    async listMine() {
      try {
        const answer = await capQuery(client, 'personalDeviceApp', 'listMine', {}, { rethrow: true })
        if (answer === null) return { ok: false, reason: 'unsupported', message: 'personal-device-app is not available' } // i18n-ok: log detail, never shown
        const rows: readonly unknown[] = Array.isArray(answer) ? answer : []
        return { ok: true, value: rows.filter(isOwnDevice) }
      } catch (error: unknown) {
        return failure(error)
      }
    },
    async adopt(deviceId, installationId) {
      try {
        const answer = await capMutateOrThrow(client, 'personalDeviceApp', 'adopt', { deviceId, installationId })
        return Number.isInteger(answer.deviceId) && answer.deviceId > 0 ? { ok: true, value: answer.deviceId } : BAD_ANSWER
      } catch (error: unknown) {
        return failure(error)
      }
    },
    async report(input) {
      try {
        const answer = await withQueryDeadline(capMutateOrThrow(client, 'personalDeviceApp', 'report', input), 'personalDeviceApp.report', REPORT_DEADLINE_MS)
        if (typeof answer.accepted !== 'boolean') return BAD_ANSWER
        return { ok: true, value: answer.accepted ? { accepted: true } : { accepted: false, reason: answer.reason ?? 'unspecified' } }
      } catch (error: unknown) {
        return { ok: false, reason: reportFailureReason(error), message: messageOf(error) }
      }
    },
    async places() {
      try {
        const answer = await capQuery(client, 'places', 'list', {}, { rethrow: true })
        if (answer === null) return { ok: false, reason: 'unsupported', message: 'places is not available' } // i18n-ok: log detail, never shown
        return { ok: true, value: Array.isArray(answer) ? answer.filter(isHubPlace) : [] }
      } catch (error: unknown) {
        return failure(error)
      }
    },
    async unregister(deviceId) {
      try {
        await capMutateOrThrow(client, 'personalDeviceApp', 'unregister', { deviceId })
        return { ok: true, value: true }
      } catch (error: unknown) {
        if (/personal-device\.not-found/.test(messageOf(error))) return { ok: true, value: true }
        return failure(error)
      }
    },
  }
}
