/**
 * How the phone gets a push identity (planning#957). The provider is the seam the coordinator talks to: the
 * hub-and-relay one (`hub-relay-provider.ts`) registers at the push relay and then at the hub; the fake only
 * exists for specs and the dev switch.
 *
 * The phone makes its own key pair (the private half stays in the native module, `ensurePushKey`): a provider
 * receives only the public half, and nothing it returns carries a secret.
 */

import type { LiveProtocol } from '../../store/device-settings-store.js'

export interface PushRegistrationRequest {
  readonly apnsToken: string
  readonly appId: string
  readonly deviceName: string
  /** The public key the hub seals pushes with (JWK text). */
  readonly publicKeyJwk: string
  /** `base64url(SHA256(n || e))` of that key. */
  readonly keyFingerprint: string
  /** `missing`: this phone holds no usable extension credential, so the hub always mints a new one. Never after a revoke. */
  readonly extensionCredential?: 'missing'
  /** Set by a phone registered for calls only (Android, planning#1756). */
  readonly callPush?: CallPushRequest
}

export interface CallPushRequest {
  readonly hubKey: string
  /** False once the switch went off, the person changed or the hub was removed: nothing is confirmed then. */
  readonly isStillWanted: () => Promise<boolean>
}

/** What an extension needs to call the hub: where, with what, until when (epoch ms). */
export interface ExtensionCredential {
  readonly apiBaseUrl: string
  readonly token: string
  readonly expiresAt: number
}

export interface PushRegistration {
  /** The hub's personal-device id. */
  readonly deviceId: string
  /** The key the hub now holds. */
  readonly keyFingerprint: string
  /**
   * The hub's extension credential, present ONLY when this registration freshly minted one (absent: keep the stored
   * one). It is not the viewer session and never replaces it: the extensions read it from the app-group slot.
   */
  readonly extensionCredential?: ExtensionCredential
  /** The device at the relay and the App Attest key it is bound to; opaque to the coordinator, handed back on updates. */
  readonly relayDeviceId?: string
  readonly appAttestKeyId?: string
  /** The hub's id at the relay, when registering already told it: a ring names it. */
  readonly hubId?: string
  /** The https relay the registration was made at; a sign-out takes the call token back there (planning#1756). */
  readonly relayBaseUrl?: string
}

/** What a later call needs to name a registration: the ids a provider returned, nothing secret. */
export interface PushRegistrationRef {
  readonly deviceId: string
  readonly relayDeviceId?: string
  readonly appAttestKeyId?: string
  /** Drain attempts that came back unauthorized (relay-only entries); no secret. */
  readonly attempts?: number
}

/** The walkie token the relay says it dropped (410 `gone`): the watch's call token. */
export type WalkieTokenKind = 'watch-voip'

export type PushRegistrationFailureReason = 'unreachable' | 'rejected' | 'unauthorized' | 'unsupported'

export interface PushRegistrationFailure {
  readonly ok: false
  readonly reason: PushRegistrationFailureReason
  /** A relay device made and not revoked (the revoke failed): the coordinator queues it, no secret inside. */
  readonly revokeLater?: PushRegistrationRef
  /** The relay answered 410 for this walkie token: it must be dropped here and asked for again. */
  readonly goneToken?: WalkieTokenKind
}

/** What the phone holds for the walkie: the watch's registration; null = none. The phone is woken by its call token. */
export interface PushWalkieTokens {
  readonly watch: { readonly voipToken: string; readonly publicKeyJwk: string; readonly keyFingerprint: string } | null
}

export type PushRegisterResult = { readonly ok: true; readonly registration: PushRegistration } | PushRegistrationFailure
export type PushUnregisterResult = { readonly ok: true } | PushRegistrationFailure
/** The call token reached BOTH the relay and the hub; `hubId` is the hub's id at the relay (the name a ring carries). */
export type PushCallTokenResult =
  | { readonly ok: true; readonly hubId: string; readonly relayBaseUrl?: string }
  | PushRegistrationFailure

export interface PushRegistrationProvider {
  register(request: PushRegistrationRequest): Promise<PushRegisterResult>
  /** The APNs token changed. `rejected` means the registration is gone and the phone must register again. */
  updateToken(ref: PushRegistrationRef, apnsToken: string): Promise<PushUnregisterResult>
  /**
   * Hands the phone's CALL token (PushKit) to the relay, which holds it to send, AND to the hub, which reads it to
   * know the phone can be rung (planning#972). `null` withdraws it at both. Relay first; ok only when both took it.
   */
  setCallToken(ref: PushRegistrationRef, voipToken: string | null): Promise<PushCallTokenResult>
  /**
   * Hands the walkie's tokens (the watch's call token plus wake key) to the relay AND the hub, relay first, exactly
   * as the call token. `null` withdraws. ok only when both took them.
   */
  setWalkieTokens(ref: PushRegistrationRef, tokens: PushWalkieTokens): Promise<PushCallTokenResult>
  /**
   * Hands the phone's WIDGET push token (iOS 26) to the relay only; `null` withdraws it (planning#1443). The hub is told
   * separately, through `setWidgetPush`, and only after this was accepted: the hub never sends without the flag.
   */
  setWidgetToken(ref: PushRegistrationRef, widgetToken: string | null): Promise<PushUnregisterResult>
  /** Tells THIS hub whether the phone can be reached by a widget push (false when the token was withdrawn). */
  setWidgetPush(ref: PushRegistrationRef, enabled: boolean): Promise<PushUnregisterResult>
  /** Tells THIS hub how this phone wants its live pictures, for the live view inside a notification (planning#1368). */
  setLiveProtocol(ref: PushRegistrationRef, liveProtocol: LiveProtocol): Promise<PushUnregisterResult>
  /** What the hub said it holds, since the last time this was asked. `null`: it said nothing. */
  heardLiveProtocol(): LiveProtocol | null
  /** The phone made a new key (the old one was lost, or a rotation). */
  rotateKey(ref: PushRegistrationRef, publicKeyJwk: string, keyFingerprint: string): Promise<PushUnregisterResult>
  /**
   * Asks THIS hub whether a device id is its own registration of this phone (the hub checks the id against the
   * installation). `ok` = ours; a `rejected` failure = the hub deliberately refused the id (not ours); anything
   * else, including a server fault or an unreachable hub, decides nothing. It is a write at the hub (the update
   * bumps its `updatedAt`), but it sends the token the registration already has, so nothing else changes.
   */
  confirmOwnership(ref: PushRegistrationRef, apnsToken: string): Promise<PushUnregisterResult>
  /** Stops pushing to this phone. Idempotent: a registration that is already gone is `ok`. */
  unregister(ref: PushRegistrationRef): Promise<PushUnregisterResult>
}

/** A queued entry for a relay device the hub never learned of; `unregister` revokes it at the relay by assertion. */
export const RELAY_ONLY_PREFIX = 'relay-only:'
