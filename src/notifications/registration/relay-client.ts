/**
 * The phone's side of the push relay (planning#957 5.2): challenge, App Attest registration, token update by
 * assertion, and revoke by the device credential. Pure `fetch`, injectable, no logging: a credential, a token
 * and an attestation never reach a log line, so nothing here has one.
 *
 * The relay rebuilds a canonical string from the request and checks the App Attest signature over its hash
 * (`relay-devices/relay-canonical.ts` on the relay):
 *   register: v1|register|<challenge>|<appId>|<hubId or empty>|<apnsToken>
 *   assert:   v1|assert|<METHOD>|<path>|<challenge>|<sha256hex(raw body, empty when none)>
 * `clientDataHash` is the SHA-256 of that string, base64. The assertion covers the RAW body, so the string that
 * is hashed is the very string that is sent.
 */
import { sha256 } from '../../device-cert/sha256.js'
import type { PushRegistrationFailureReason, WalkieTokenKind } from './provider.js'

const API_PREFIX = '/api/v1/relay'

export interface RelayFetchInit {
  readonly method: 'POST' | 'PATCH' | 'DELETE'
  readonly headers: Readonly<Record<string, string>>
  readonly body?: string
}

export interface RelayFetchResponse {
  readonly status: number
  json(): Promise<unknown>
}

export type RelayFetch = (url: string, init: RelayFetchInit) => Promise<RelayFetchResponse>

/** What the native App Attest module offers; every value is public material. */
export interface RelayAttestPort {
  /** The key id of this installation; `reset` makes a new one (the relay accepts a key for one registration). */
  keyId(reset: boolean): Promise<string>
  attest(keyId: string, clientDataHashBase64: string): Promise<string>
  assert(keyId: string, clientDataHashBase64: string): Promise<string>
}

export interface RelayClientDeps {
  readonly fetch: RelayFetch
  /** The relay origin the hub named (`getPushRelayInfo`), never one the phone chose. */
  readonly baseUrl: string
  readonly attest: RelayAttestPort
}

export type RelayResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: PushRegistrationFailureReason; readonly goneToken?: WalkieTokenKind }

export interface RelayRegistered {
  readonly relayDeviceId: string
  /** `rdc_...`, shown once by the relay: handed to the hub and dropped. */
  readonly sendCredential: string
  readonly appAttestKeyId: string
}

/** The relay's cap on the optional app version string (not part of the attested canonical string). */
export const RELAY_APP_VERSION_MAX = 60

export interface RelayRegisterInput {
  readonly appId: string
  readonly apnsToken: string
  readonly hubId: string | null
  readonly appVersion?: string
}

export interface RelayClient {
  register(input: RelayRegisterInput): Promise<RelayResult<RelayRegistered>>
  updateToken(input: { relayDeviceId: string; appAttestKeyId: string; apnsToken: string }): Promise<RelayResult<void>>
  /**
   * The phone's CALL token (PushKit), by assertion; `null` withdraws it. A separate call from the alert token: the
   * relay takes it only on a PATCH, never on the registration (planning#972).
   */
  /**
   * Relay token kind `watch-voip` (the watch). The patch body names it `watchVoipToken`, and always carries
   * `pushToTalkToken: null` so a channel token left by an earlier build is cleared.
   */
  setWalkieTokens(input: { relayDeviceId: string; appAttestKeyId: string; watchVoipToken: string | null }): Promise<RelayResult<void>>
  setVoipToken(input: { relayDeviceId: string; appAttestKeyId: string; voipToken: string | null }): Promise<RelayResult<void>>
  /** `setVoipToken(null)` telling the HTTP status, for a caller that owes it (planning#1756); null: not asked. */
  withdrawVoipToken(input: { relayDeviceId: string; appAttestKeyId: string }): Promise<number | null>
  /** The phone's WIDGET push token (iOS 26, planning#1443), by assertion; `null` withdraws it. The relay takes it only on a PATCH. */
  setWidgetToken(input: { relayDeviceId: string; appAttestKeyId: string; widgetToken: string | null }): Promise<RelayResult<void>>
  revoke(input: { relayDeviceId: string; credential: string }): Promise<RelayResult<void>>
  /** Revoke with an App Attest assertion (no body), for a device whose credential was never kept. */
  revokeByAssertion(input: { relayDeviceId: string; appAttestKeyId: string }): Promise<RelayResult<void>>
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function toBase64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0
    const b1 = bytes[i + 1] ?? 0
    const b2 = bytes[i + 2] ?? 0
    out += BASE64.charAt(b0 >> 2) + BASE64.charAt(((b0 & 3) << 4) | (b1 >> 4))
    out += i + 1 < bytes.length ? BASE64.charAt(((b1 & 15) << 2) | (b2 >> 6)) : '='
    out += i + 2 < bytes.length ? BASE64.charAt(b2 & 63) : '='
  }
  return out
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

const encode = (text: string): Uint8Array => new TextEncoder().encode(text)
const clientDataHash = (canonical: string): string => toBase64(sha256(encode(canonical)))

function failureOf(status: number): PushRegistrationFailureReason {
  if (status === 404) return 'unsupported'
  if (status === 401 || status === 403) return 'unauthorized'
  if (status === 429 || status >= 500) return 'unreachable'
  return 'rejected'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function stringField(value: unknown, key: string): string | null {
  if (!isRecord(value)) return null
  const field = value[key]
  return typeof field === 'string' && field !== '' ? field : null
}

interface RelayAnswer {
  readonly status: number
  readonly body: unknown
}

/** The relay's answer to an assertion whose counter was overtaken (`verifyAssertion` on the relay). */
function isLostAssertion(answer: RelayAnswer): boolean {
  return answer.status === 401 && stringField(answer.body, 'message') === 'assertion refused'
}

export function createRelayClient(deps: RelayClientDeps): RelayClient {
  const base = deps.baseUrl.replace(/\/+$/, '')

  async function send(path: string, init: RelayFetchInit): Promise<RelayAnswer | null> {
    try {
      const response = await deps.fetch(`${base}${path}`, init)
      const body = await response.json().catch((): unknown => null)
      return { status: response.status, body }
    } catch {
      return null
    }
  }

  async function challenge(): Promise<RelayResult<string>> {
    const answer = await send(`${API_PREFIX}/challenge`, { method: 'POST', headers: {} })
    if (answer === null) return { ok: false, reason: 'unreachable' }
    if (answer.status < 200 || answer.status >= 300) return { ok: false, reason: failureOf(answer.status) }
    const value = stringField(answer.body, 'challenge')
    return value === null ? { ok: false, reason: 'rejected' } : { ok: true, value }
  }

  /**
   * One request on the relay device, signed with an App Attest assertion over its raw body. Native code signs with the
   * same key (`LiveRelayClient`), and the relay takes the key's counter only upwards: of two requests at once, the one
   * that arrives second is refused. That answer, and no other, is asked again once with a new challenge.
   */
  async function asserted(
    method: 'PATCH' | 'DELETE',
    { relayDeviceId, appAttestKeyId }: { relayDeviceId: string; appAttestKeyId: string },
    body?: string,
  ): Promise<RelayResult<RelayAnswer>> {
    const first = await assertedOnce(method, relayDeviceId, appAttestKeyId, body)
    return first.ok && isLostAssertion(first.value) ? assertedOnce(method, relayDeviceId, appAttestKeyId, body) : first
  }

  async function assertedOnce(
    method: 'PATCH' | 'DELETE',
    relayDeviceId: string,
    appAttestKeyId: string,
    body: string | undefined,
  ): Promise<RelayResult<RelayAnswer>> {
    const issued = await challenge()
    if (!issued.ok) return issued
    const path = `${API_PREFIX}/devices/${relayDeviceId}`
    let assertion: string
    try {
      const canonical = ['v1', 'assert', method, path, issued.value, toHex(sha256(encode(body ?? '')))].join('|')
      assertion = await deps.attest.assert(appAttestKeyId, clientDataHash(canonical))
    } catch {
      return { ok: false, reason: 'rejected' }
    }
    const answer = await send(path, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        'x-relay-challenge': issued.value,
        'x-relay-assertion': assertion,
      },
      ...(body === undefined ? {} : { body }),
    })
    return answer === null ? { ok: false, reason: 'unreachable' } : { ok: true, value: answer }
  }

  async function patchDevice(relayDeviceId: string, appAttestKeyId: string, body: string): Promise<RelayResult<void>> {
    const sent = await asserted('PATCH', { relayDeviceId, appAttestKeyId }, body)
    if (!sent.ok) return sent
    const answer = sent.value
    // A revoked device answers 403 {status:'revoked'}: not an authorization problem, the device must be made again.
    if (answer.status === 403 && stringField(answer.body, 'status') === 'revoked') return { ok: false, reason: 'rejected' }
    // A dead walkie token answers 410 {status:'gone', tokenKind}: the relay still knows the device, just not that token.
    if (answer.status === 410 && stringField(answer.body, 'status') === 'gone') {
      const kind = stringField(answer.body, 'tokenKind')
      if (kind === 'watch-voip') return { ok: false, reason: 'rejected', goneToken: kind }
    }
    if (answer.status < 200 || answer.status >= 300) return { ok: false, reason: failureOf(answer.status) }
    return { ok: true, value: undefined }
  }

  return {
    async register({ appId, apnsToken, hubId, appVersion }) {
      const issued = await challenge()
      if (!issued.ok) return issued
      let keyId: string
      let attestation: string
      try {
        keyId = await deps.attest.keyId(true)
        const canonical = ['v1', 'register', issued.value, appId, hubId ?? '', apnsToken].join('|')
        attestation = await deps.attest.attest(keyId, clientDataHash(canonical))
      } catch {
        return { ok: false, reason: 'rejected' }
      }
      const body = JSON.stringify({
        keyId,
        attestation,
        challenge: issued.value,
        appId,
        apnsToken,
        ...(hubId === null ? {} : { hubId }),
        ...(appVersion === undefined || appVersion === '' ? {} : { appVersion: appVersion.slice(0, RELAY_APP_VERSION_MAX) }),
      })
      const answer = await send(`${API_PREFIX}/devices`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      })
      if (answer === null) return { ok: false, reason: 'unreachable' }
      if (answer.status < 200 || answer.status >= 300) return { ok: false, reason: failureOf(answer.status) }
      const relayDeviceId = stringField(answer.body, 'relayDeviceId')
      const sendCredential = stringField(answer.body, 'sendCredential')
      if (relayDeviceId === null || sendCredential === null) return { ok: false, reason: 'rejected' }
      return { ok: true, value: { relayDeviceId, sendCredential, appAttestKeyId: keyId } }
    },

    updateToken: ({ relayDeviceId, appAttestKeyId, apnsToken }) =>
      patchDevice(relayDeviceId, appAttestKeyId, JSON.stringify({ apnsToken })),

    setWalkieTokens: ({ relayDeviceId, appAttestKeyId, watchVoipToken }) =>
      // `pushToTalkToken: null` clears the channel token an earlier build registered; the phone has no channel now.
      patchDevice(relayDeviceId, appAttestKeyId, JSON.stringify({ pushToTalkToken: null, watchVoipToken })),

    setVoipToken: ({ relayDeviceId, appAttestKeyId, voipToken }) =>
      patchDevice(relayDeviceId, appAttestKeyId, JSON.stringify({ voipToken })),

    async withdrawVoipToken(input) {
      const sent = await asserted('PATCH', input, JSON.stringify({ voipToken: null }))
      return sent.ok ? sent.value.status : null
    },

    setWidgetToken: ({ relayDeviceId, appAttestKeyId, widgetToken }) =>
      patchDevice(relayDeviceId, appAttestKeyId, JSON.stringify({ widgetToken })),

    async revokeByAssertion({ relayDeviceId, appAttestKeyId }) {
      const sent = await asserted('DELETE', { relayDeviceId, appAttestKeyId })
      if (!sent.ok) return sent
      const answer = sent.value
      if (answer.status === 404) return { ok: true, value: undefined }
      if (answer.status < 200 || answer.status >= 300) return { ok: false, reason: failureOf(answer.status) }
      return { ok: true, value: undefined }
    },

    async revoke({ relayDeviceId, credential }) {
      const answer = await send(`${API_PREFIX}/devices/${relayDeviceId}`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${credential}` },
      })
      if (answer === null) return { ok: false, reason: 'unreachable' }
      // Nothing to revoke: the relay no longer knows the device.
      if (answer.status === 404) return { ok: true, value: undefined }
      if (answer.status < 200 || answer.status >= 300) return { ok: false, reason: failureOf(answer.status) }
      return { ok: true, value: undefined }
    },
  }
}
