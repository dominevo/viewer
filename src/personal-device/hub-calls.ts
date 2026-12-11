/**
 * The hub's `personal-device-app` methods the reporting needs beyond push: list, adopt, report, unregister.
 *
 * Typed through the generated caps; every answer is still checked at the boundary. A failure keeps the reason
 * vocabulary of the push calls (`hubFailureReason`) so one place classifies a refusal.
 */
import { capMutateOrThrow, capQuery } from '../data/cap-query.js'
import type { CapInput, CapOutput } from '../data/cap-types.js'
import { hubFailureReason } from '../notifications/registration/hub-push-calls.js'
import type { PushRegistrationFailureReason } from '../notifications/registration/provider.js'

export type PersonalHubResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: PushRegistrationFailureReason; readonly message: string }

export type OwnDevice = CapOutput<'personalDeviceApp', 'listMine'>[number]
export type ReportInput = CapInput<'personalDeviceApp', 'report'>
export type ReportAnswer = { readonly accepted: true } | { readonly accepted: false; readonly reason: string }

export type HubPlace = CapOutput<'places', 'list'>[number]

export interface PersonalDeviceHubApi {
  listMine(): Promise<PersonalHubResult<readonly OwnDevice[]>>
  adopt(deviceId: number, installationId: string): Promise<PersonalHubResult<number>>
  report(input: ReportInput): Promise<PersonalHubResult<ReportAnswer>>
  /** The hub's places (`places.list`, open to every signed-in user): the circles background monitoring watches. */
  places(): Promise<PersonalHubResult<readonly HubPlace[]>>
  /** A device that is already gone is removed: `ok`. */
  unregister(deviceId: number): Promise<PersonalHubResult<true>>
}

type Client = Record<string, unknown>

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function failure(error: unknown): { readonly ok: false; readonly reason: PushRegistrationFailureReason; readonly message: string } {
  return { ok: false, reason: hubFailureReason(error), message: messageOf(error) }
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
        const answer = await capMutateOrThrow(client, 'personalDeviceApp', 'report', input)
        if (typeof answer.accepted !== 'boolean') return BAD_ANSWER
        return { ok: true, value: answer.accepted ? { accepted: true } : { accepted: false, reason: answer.reason ?? 'unspecified' } }
      } catch (error: unknown) {
        return failure(error)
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
