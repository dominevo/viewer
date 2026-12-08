/**
 * The hub's `personal-device-app` push methods as the provider needs them (planning#957 P2).
 *
 * The viewer's generated client does not carry these methods yet (the hub change is not released), so the
 * input and output shapes are written here as named types and the answers are checked at the boundary, not
 * trusted. When the generated cap types gain `personalDeviceApp`, this file is replaced by typed `capQuery` /
 * `capMutateOrThrow` calls and the interface below stays.
 */
import { isForbiddenError } from '../../auth/forbidden.js'
import { isUnauthorizedError } from '../../auth/unauthorized.js'
import type { PushRegistrationFailureReason } from './provider.js'

export type HubPushResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: PushRegistrationFailureReason }

export interface HubPushRelayInfo {
  /** The relay origin (https); the hub names it, the phone never chooses one. */
  readonly relayBaseUrl: string
  /** Anonymous, random, made once by the hub. */
  readonly hubId: string
}

export interface HubPersonalDeviceInput {
  readonly installationId: string
  readonly name: string
  readonly kind: 'phone' | 'tablet'
  readonly model: string
  readonly osName: string
  readonly osVersion: string
  readonly appVersion: string
}

/** What the hub shows for a phone besides its name and installation. */
export type HubDeviceDescription = Omit<HubPersonalDeviceInput, 'installationId' | 'name'>

export interface HubRegisterPushInput {
  readonly deviceId: number
  readonly installationId: string
  readonly platform: 'ios'
  readonly appId: string
  readonly environment: 'production'
  readonly apnsToken: string
  readonly publicKeyJwk: string
  readonly keyFingerprint: string
  readonly relay: { readonly relayDeviceId: string; readonly sendCredential: string }
}

export interface HubUpdatePushInput {
  readonly deviceId: number
  readonly installationId: string
  readonly apnsToken?: string
  readonly publicKeyJwk?: string
  readonly keyFingerprint?: string
}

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return (typeof value === 'object' || typeof value === 'function') && value !== null
}

function procedure(client: Client, method: string, verb: 'query' | 'mutate'): ((input: unknown) => Promise<unknown>) | null {
  const router = client['personalDeviceApp']
  if (!isRecord(router)) return null
  const entry = router[method]
  if (!isRecord(entry)) return null
  const call = entry[verb]
  return typeof call === 'function' ? (input) => Promise.resolve(Reflect.apply(call, entry, [input])) : null
}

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

/** A refusal the hub gave is `rejected`; a call that never got an answer is `unreachable`; an absent method is `unsupported`. */
export function hubFailureReason(error: unknown): PushRegistrationFailureReason {
  if (isUnauthorizedError(error) || isForbiddenError(error)) return 'unauthorized'
  const code = codeOf(error)
  if (code === 'NOT_FOUND' && /No procedure|not.*(found|available)/i.test(messageOf(error))) return 'unsupported'
  if (code === null) return 'unreachable'
  return 'rejected'
}

const ALREADY_GONE = /personal-device\.(not-found|push-not-registered)/

function isString(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

export function createHubPushApi(client: Client): HubPushApi {
  async function call<T>(
    method: string,
    verb: 'query' | 'mutate',
    input: unknown,
    read: (answer: unknown) => T | null,
  ): Promise<HubPushResult<T>> {
    const run = procedure(client, method, verb)
    if (run === null) return { ok: false, reason: 'unsupported' }
    try {
      const value = read(await run(input))
      return value === null ? { ok: false, reason: 'rejected' } : { ok: true, value }
    } catch (error: unknown) {
      return { ok: false, reason: hubFailureReason(error) }
    }
  }

  return {
    getPushRelayInfo: () =>
      call('getPushRelayInfo', 'query', {}, (answer) => {
        if (!isRecord(answer)) return null
        const relayBaseUrl = answer['relayBaseUrl']
        const hubId = answer['hubId']
        return isString(relayBaseUrl) && isString(hubId) ? { relayBaseUrl, hubId } : null
      }),
    ensureDevice: (input) =>
      call('register', 'mutate', input, (answer) => {
        const id = isRecord(answer) ? answer['deviceId'] : null
        return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null
      }),
    registerPush: (input) => call('registerPush', 'mutate', input, (answer) => (isRecord(answer) && answer['ok'] === true ? true : null)),
    updatePush: (input) => call('updatePush', 'mutate', input, (answer) => (isRecord(answer) && answer['ok'] === true ? true : null)),
    async unregisterPush(deviceId) {
      const run = procedure(client, 'unregisterPush', 'mutate')
      if (run === null) return { ok: false, reason: 'unsupported' }
      try {
        await run({ deviceId })
        return { ok: true, value: true }
      } catch (error: unknown) {
        if (ALREADY_GONE.test(messageOf(error))) return { ok: true, value: true }
        return { ok: false, reason: hubFailureReason(error) }
      }
    },
  }
}
