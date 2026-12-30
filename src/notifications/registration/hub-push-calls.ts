/**
 * The hub's `personal-device-app` push methods as the provider needs them (planning#957 P2): typed calls
 * through the generated caps, with every answer still checked at the boundary (typed is not validated).
 */
import { z } from 'zod'
import { capMutateOrThrow, capQuery } from '../../data/cap-query.js'
import type { CapInput, CapOutput } from '../../data/cap-types.js'
import { isForbiddenError } from '../../auth/forbidden.js'
import { isUnauthorizedError } from '../../auth/unauthorized.js'
import type { LiveProtocol } from '../../store/device-settings-store.js'
import type { PushRegistrationFailureReason } from './provider.js'

export type HubPushResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: PushRegistrationFailureReason }

export type HubPushRelayInfo = CapOutput<'personalDeviceApp', 'getPushRelayInfo'>
export type HubPersonalDeviceInput = CapInput<'personalDeviceApp', 'register'>
/** `registerPush` / `updatePush` carry the walkie's push identities (`watch`) in the generated input. */
export type HubRegisterPushInput = CapInput<'personalDeviceApp', 'registerPush'>
export type HubUpdatePushInput = CapInput<'personalDeviceApp', 'updatePush'>

/** What the hub shows for a phone besides its name and installation. */
export type HubDeviceDescription = Omit<HubPersonalDeviceInput, 'installationId' | 'name'>

/**
 * The hub's per-device extension credential (planning#1285): a bearer for the notification extensions, scoped to a few
 * read routes. Only a fresh mint carries it; an answer without one means "keep what you hold".
 */
const extensionCredentialSchema = z.strictObject({ token: z.string().min(1), expiresAt: z.number().int().positive() })
export type HubExtensionCredential = z.infer<typeof extensionCredentialSchema>

/** What `registerPush` answered: the credential when one was minted now, else null. A malformed one is null too. */
export interface HubRegisterPushAnswer {
  readonly extensionCredential: HubExtensionCredential | null
  /**
   * The https base the hub tells the extensions to call (its `publicEndpoint`), or null: unresolved, plain http, an
   * older hub that does not say, or anything that is not an https origin. The app never derives one itself.
   */
  readonly mediaBase: string | null
}

export function parseMediaBase(raw: unknown): string | null {
  return typeof raw === 'string' && raw.startsWith('https://') && raw.length > 'https://'.length ? raw : null
}

export function parseExtensionCredential(raw: unknown): HubExtensionCredential | null {
  const parsed = extensionCredentialSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

/** What the hub is told about a phone's widget push: the registration it is about, and whether the phone can be reached. */
export interface HubWidgetPushInput {
  readonly deviceId: number
  readonly installationId: string
  readonly widgetPush: boolean
}

/**
 * How this phone wants its live pictures (planning#1368). A hub that does not know the field drops it and answers as
 * always: the live view of a notification then stays on WebRTC. One that knows it says what it holds in every
 * `updatePush` answer (`heardLiveProtocol`).
 */
export interface HubLiveProtocolInput {
  readonly deviceId: number
  readonly installationId: string
  readonly liveProtocol: LiveProtocol
}

export interface HubPushApi {
  getPushRelayInfo(): Promise<HubPushResult<HubPushRelayInfo>>
  /** `register`: idempotent per (installation, user); answers the device id. */
  ensureDevice(input: HubPersonalDeviceInput): Promise<HubPushResult<number>>
  registerPush(input: HubRegisterPushInput): Promise<HubPushResult<HubRegisterPushAnswer>>
  updatePush(input: HubUpdatePushInput): Promise<HubPushResult<true>>
  /**
   * Asks whether this hub owns `deviceId` for this installation, by an update that changes nothing it does not
   * already hold. `ok` = its own; `rejected` ONLY for the hub's deliberate ownership refusals (see `OWNERSHIP_REFUSALS`);
   * every other failure (a 500, a timeout, a node offline, no network) is `unreachable`: undecided.
   */
  confirmDevice(input: HubUpdatePushInput): Promise<HubPushResult<true>>
  /**
   * `widgetPush` on `updatePush` (planning#1443): the flag alone, so nothing else of the registration is touched.
   */
  setWidgetPush(input: HubWidgetPushInput): Promise<HubPushResult<true>>
  /** The choice alone, through `updatePush` as well. */
  setLiveProtocol(input: HubLiveProtocolInput): Promise<HubPushResult<true>>
  /**
   * What the hub said it holds as this phone's live protocol, in the last `updatePush` answer that said it; asking
   * forgets it. `null`: it said nothing.
   */
  heardLiveProtocol(): LiveProtocol | null
  /** A phone with no push registration (or no device) is already unregistered: `ok`. */
  unregisterPush(deviceId: number): Promise<HubPushResult<true>>
}

type Client = Record<string, unknown>

function messageOf(error: unknown): string {
  return typeof error === 'object' && error !== null && typeof Reflect.get(error, 'message') === 'string'
    ? String(Reflect.get(error, 'message'))
    : ''
}

/** The tRPC code of an answer the hub gave; null when there was no answer. */
export function codeOf(error: unknown): string | null {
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

/**
 * The stable domain code a provider refusal carries (`userError`, D863). The hub answers it as a tRPC error whose
 * `data.code` is a generic INTERNAL_SERVER_ERROR (these codes are not mapped to a 4xx) and whose `data.i18n.code`
 * is `personal-device.<reason>`; the message is the English or localized text, never the code. A refusal that
 * reaches the client as FORBIDDEN keeps the same `data.i18n`.
 */
export function domainCodeOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null
  const direct: unknown = Reflect.get(error, 'data')
  const shape: unknown = Reflect.get(error, 'shape')
  const shaped = typeof shape === 'object' && shape !== null ? Reflect.get(shape, 'data') : undefined
  for (const data of [direct, shaped]) {
    if (typeof data !== 'object' || data === null) continue
    const i18n: unknown = Reflect.get(data, 'i18n')
    const code = typeof i18n === 'object' && i18n !== null ? Reflect.get(i18n, 'code') : null
    if (typeof code === 'string') return code
  }
  return null
}

/** The hub saying "this device id is not mine / not this phone's": the only answers that mean not-ours. */
const OWNERSHIP_REFUSALS: ReadonlySet<string> = new Set([
  'personal-device.not-found',
  'personal-device.not-owner',
  'personal-device.installation-mismatch',
  'personal-device.push-not-registered',
])

/** Classifies a failed ownership probe: a deliberate refusal is `rejected`, everything else is undecided. */
function confirmFailureReason(error: unknown): PushRegistrationFailureReason {
  const domain = domainCodeOf(error)
  if (domain !== null && OWNERSHIP_REFUSALS.has(domain)) return 'rejected'
  const reason = hubFailureReason(error)
  // `rejected` here would mean "some coded error", which says nothing about ownership.
  return reason === 'rejected' ? 'unreachable' : reason
}

const ALREADY_GONE = /personal-device\.(not-found|push-not-registered)/

function isNonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

/** An older hub says nothing, and nothing else is read from the answer here. */
const updatePushEchoSchema = z.object({ liveProtocol: z.enum(['hub', 'webrtc']).optional().catch(undefined) })

export function createHubPushApi(client: Client): HubPushApi {
  let heard: LiveProtocol | null = null
  async function sendUpdate(input: HubUpdatePushInput) {
    const answer = await capMutateOrThrow(client, 'personalDeviceApp', 'updatePush', input)
    const echo = updatePushEchoSchema.safeParse(answer)
    if (echo.success && echo.data.liveProtocol !== undefined) heard = echo.data.liveProtocol
    return answer
  }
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
      mutation(async () => {
        const answer = await capMutateOrThrow(client, 'personalDeviceApp', 'registerPush', input)
        if (answer.ok !== true) return null
        return {
          extensionCredential: parseExtensionCredential(Reflect.get(answer, 'extensionCredential')),
          mediaBase: parseMediaBase(Reflect.get(answer, 'mediaBase')),
        }
      }),
    updatePush: (input) =>
      mutation(async () => ((await sendUpdate(input)).ok === true ? true : null)),
    setWidgetPush: (input) =>
      mutation(async () => ((await sendUpdate(input)).ok === true ? true : null)),
    setLiveProtocol: (input) =>
      mutation(async () => ((await sendUpdate(input)).ok === true ? true : null)),
    async confirmDevice(input) {
      try {
        const answer = await sendUpdate(input)
        return answer.ok === true ? { ok: true, value: true } : { ok: false, reason: 'unreachable' }
      } catch (error: unknown) {
        return { ok: false, reason: confirmFailureReason(error) }
      }
    },
    heardLiveProtocol() {
      const said = heard
      heard = null
      return said
    },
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
