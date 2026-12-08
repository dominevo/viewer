/**
 * The hub's `personal-device-app` push methods as the provider needs them (planning#957 P2): typed calls
 * through the generated caps, with every answer still checked at the boundary (typed is not validated).
 */
import { capMutateOrThrow, capQuery } from '../../data/cap-query.js'
import type { CapInput, CapOutput } from '../../data/cap-types.js'
import { isForbiddenError } from '../../auth/forbidden.js'
import { isUnauthorizedError } from '../../auth/unauthorized.js'
import type { PushRegistrationFailureReason } from './provider.js'

export type HubPushResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: PushRegistrationFailureReason }

export type HubPushRelayInfo = CapOutput<'personalDeviceApp', 'getPushRelayInfo'>
export type HubPersonalDeviceInput = CapInput<'personalDeviceApp', 'register'>
export type HubRegisterPushInput = CapInput<'personalDeviceApp', 'registerPush'>
export type HubUpdatePushInput = CapInput<'personalDeviceApp', 'updatePush'>

/** What the hub shows for a phone besides its name and installation. */
export type HubDeviceDescription = Omit<HubPersonalDeviceInput, 'installationId' | 'name'>

export interface HubPushApi {
  getPushRelayInfo(): Promise<HubPushResult<HubPushRelayInfo>>
  /** `register`: idempotent per (installation, user); answers the device id. */
  ensureDevice(input: HubPersonalDeviceInput): Promise<HubPushResult<number>>
  registerPush(input: HubRegisterPushInput): Promise<HubPushResult<true>>
  updatePush(input: HubUpdatePushInput): Promise<HubPushResult<true>>
  /** A phone with no push registration (or no device) is already unregistered: `ok`. */
  unregisterPush(deviceId: number): Promise<HubPushResult<true>>
}

type Client = Record<string, unknown>

function messageOf(error: unknown): string {
  return typeof error === 'object' && error !== null && typeof Reflect.get(error, 'message') === 'string'
    ? String(Reflect.get(error, 'message'))
    : ''
}

function codeOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null
  const data: unknown = Reflect.get(error, 'data')
  const code = typeof data === 'object' && data !== null ? Reflect.get(data, 'code') : null
  return typeof code === 'string' ? code : null
}

/** The cap helpers' own "router or method missing" error. */
const ABSENT_METHOD = /^personalDeviceApp(\.\w+)? is not available$/

/** A refusal the hub gave is `rejected`; a call that never got an answer is `unreachable`; an absent method is `unsupported`. */
export function hubFailureReason(error: unknown): PushRegistrationFailureReason {
  if (isUnauthorizedError(error) || isForbiddenError(error)) return 'unauthorized'
  if (ABSENT_METHOD.test(messageOf(error))) return 'unsupported'
  const code = codeOf(error)
  if (code === 'NOT_FOUND' && /No procedure|not.*(found|available)/i.test(messageOf(error))) return 'unsupported'
  if (code === null) return 'unreachable'
  return 'rejected'
}

const ALREADY_GONE = /personal-device\.(not-found|push-not-registered)/

function isNonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

export function createHubPushApi(client: Client): HubPushApi {
  async function mutation<T>(run: () => Promise<T | null>): Promise<HubPushResult<T>> {
    try {
      const value = await run()
      return value === null ? { ok: false, reason: 'rejected' } : { ok: true, value }
    } catch (error: unknown) {
      return { ok: false, reason: hubFailureReason(error) }
    }
  }

  return {
    async getPushRelayInfo() {
      try {
        const answer = await capQuery(client, 'personalDeviceApp', 'getPushRelayInfo', {}, { rethrow: true })
        if (answer === null) return { ok: false, reason: 'unsupported' }
        return isNonEmpty(answer.relayBaseUrl) && isNonEmpty(answer.hubId)
          ? { ok: true, value: { relayBaseUrl: answer.relayBaseUrl, hubId: answer.hubId } }
          : { ok: false, reason: 'rejected' }
      } catch (error: unknown) {
        return { ok: false, reason: hubFailureReason(error) }
      }
    },
    ensureDevice: (input) =>
      mutation(async () => {
        const answer = await capMutateOrThrow(client, 'personalDeviceApp', 'register', input)
        const id = answer.deviceId
        return Number.isInteger(id) && id > 0 ? id : null
      }),
    registerPush: (input) =>
      mutation(async () => ((await capMutateOrThrow(client, 'personalDeviceApp', 'registerPush', input)).ok === true ? true : null)),
    updatePush: (input) =>
      mutation(async () => ((await capMutateOrThrow(client, 'personalDeviceApp', 'updatePush', input)).ok === true ? true : null)),
    async unregisterPush(deviceId) {
      try {
        await capMutateOrThrow(client, 'personalDeviceApp', 'unregisterPush', { deviceId })
        return { ok: true, value: true }
      } catch (error: unknown) {
        if (ALREADY_GONE.test(messageOf(error))) return { ok: true, value: true }
        return { ok: false, reason: hubFailureReason(error) }
      }
    },
  }
}
