/**
 * Call pushes on an Android phone (planning#1756): the native registration with the push relay, one per hub. The
 * iPhone's own registration is `index.ts`; these answer "not supported" everywhere else.
 *
 * A registration has two steps: `registerAndroidCallPush` (relay), then the hub's `registerPush` with what it returned,
 * then `confirmAndroidCallPush`. It rings only once confirmed.
 */
import { requireOptionalNativeModule } from 'expo'

export const ANDROID_CALL_PUSH_REASONS = [
  'ok',
  'not-supported',
  'not-configured',
  'unreachable',
  'refused',
  'no-secure-hardware',
  'no-google-services',
] as const

export type AndroidCallPushReason = (typeof ANDROID_CALL_PUSH_REASONS)[number]

export interface AndroidCallPushReadiness {
  /** `ok`: this phone and build can register. */
  readonly reason: AndroidCallPushReason
  readonly notificationsAllowed: boolean
  /** Android 14+: without it a ring is a banner and does not light a locked screen. */
  readonly fullScreenAllowed: boolean
}

export interface AndroidCallPushInput {
  /** The app's key of the hub (the saved server). */
  readonly hubKey: string
  readonly relayBaseUrl: string
  readonly appId: string
  /** The hub's own id. */
  readonly hubId: string | null
  readonly appVersion?: string
}

export interface AndroidCallPushRegistered {
  readonly reason: 'ok'
  readonly relayDeviceId: string
  readonly sendCredential: string
  readonly publicKeyJwk: string
  readonly keyFingerprint: string
}

export type AndroidCallPushRegistration =
  | AndroidCallPushRegistered
  | { readonly reason: Exclude<AndroidCallPushReason, 'ok'> }

/** The hub's extension credential of this phone; `apiBaseUrl` is https. */
export interface AndroidCallCredential {
  readonly apiBaseUrl: string
  readonly token: string
  /** Epoch milliseconds. */
  readonly expiresAt: number
}

export interface AndroidCallPushStatus {
  /** Confirmed: this hub's rings reach the phone. */
  readonly registered: boolean
  readonly relayDeviceId: string | null
  readonly keyFingerprint: string
  /** The relay dropped the row or the key was lost: register again. */
  readonly needsRegistration: boolean
  /** The relay has a new token: send `updatePush` with `callPush: true`, then acknowledge. */
  readonly hubUpdateNeeded: boolean
  /** The relay has not had the phone's token yet: `refreshAndroidCallPush` tries again. */
  readonly tokenPending: boolean
  readonly credentialExpiresAt: number | null
}

interface AndroidCallPushNative {
  readiness(): Promise<AndroidCallPushReadiness>
  register(
    hubKey: string,
    relayBaseUrl: string,
    appId: string,
    hubId: string | null,
    appVersion: string | null,
  ): Promise<{ readonly reason: string } & Partial<Omit<AndroidCallPushRegistered, 'reason'>>>
  confirm(
    hubKey: string,
    relayDeviceId: string,
    apiBaseUrl: string | null,
    token: string | null,
    expiresAt: number | null,
  ): Promise<boolean>
  setCredential(hubKey: string, apiBaseUrl: string, token: string, expiresAt: number): Promise<boolean>
  discard(hubKey: string): Promise<void>
  revoke(hubKey: string | null): Promise<string>
  refresh(): Promise<string>
  status(hubKey: string): Promise<AndroidCallPushStatus | null>
  acknowledgeHubUpdate(hubKey: string): Promise<void>
}

const native = requireOptionalNativeModule<AndroidCallPushNative>('PushKitCallPush')

export const isAndroidCallPushAvailable = native !== null

const reasonOf = (word: string): AndroidCallPushReason =>
  ANDROID_CALL_PUSH_REASONS.find((reason) => reason === word) ?? 'refused'

export async function readAndroidCallPushReadiness(): Promise<AndroidCallPushReadiness> {
  if (native === null) return { reason: 'not-supported', notificationsAllowed: false, fullScreenAllowed: false }
  return native.readiness()
}

export async function registerAndroidCallPush(input: AndroidCallPushInput): Promise<AndroidCallPushRegistration> {
  if (native === null) return { reason: 'not-supported' }
  const answer = await native.register(
    input.hubKey,
    input.relayBaseUrl,
    input.appId,
    input.hubId,
    input.appVersion ?? null,
  )
  const reason = reasonOf(answer.reason)
  if (reason !== 'ok') return { reason }
  const { relayDeviceId, sendCredential, publicKeyJwk, keyFingerprint } = answer
  if (!relayDeviceId || !sendCredential || !publicKeyJwk || !keyFingerprint) return { reason: 'refused' }
  return { reason, relayDeviceId, sendCredential, publicKeyJwk, keyFingerprint }
}

/** The hub took the registration. `false`: there is no such registration (register again). */
export async function confirmAndroidCallPush(
  hubKey: string,
  relayDeviceId: string,
  credential: AndroidCallCredential | null,
): Promise<boolean> {
  if (native === null) return false
  return native.confirm(
    hubKey,
    relayDeviceId,
    credential?.apiBaseUrl ?? null,
    credential?.token ?? null,
    credential?.expiresAt ?? null,
  )
}

export async function setAndroidCallCredential(hubKey: string, credential: AndroidCallCredential): Promise<boolean> {
  if (native === null) return false
  return native.setCredential(hubKey, credential.apiBaseUrl, credential.token, credential.expiresAt)
}

/** The hub refused the registration: its relay row goes, the confirmed one (if any) stays. */
export async function discardAndroidCallPush(hubKey: string): Promise<void> {
  await native?.discard(hubKey)
}

/**
 * Signed out, another person, or the hub removed. It stops ringing at once; `unreachable` means only that the relay
 * will be told later.
 */
export async function revokeAndroidCallPush(hubKey: string | 'all'): Promise<AndroidCallPushReason> {
  if (native === null) return 'ok'
  return reasonOf(await native.revoke(hubKey === 'all' ? null : hubKey))
}

/** At app start and on coming to the foreground: a changed token and owed revocations go to the relay. */
export async function refreshAndroidCallPush(): Promise<AndroidCallPushReason> {
  if (native === null) return 'not-supported'
  return reasonOf(await native.refresh())
}

export async function readAndroidCallPushStatus(hubKey: string): Promise<AndroidCallPushStatus | null> {
  if (native === null) return null
  return native.status(hubKey)
}

export async function acknowledgeAndroidCallHubUpdate(hubKey: string): Promise<void> {
  await native?.acknowledgeHubUpdate(hubKey)
}
