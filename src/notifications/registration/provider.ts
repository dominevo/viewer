/**
 * How the phone gets a push identity (planning#957 P4). WHICH service issues it
 * is not decided: this is only the seam the coordinator talks to. No provider
 * ships; a real one is added behind this interface once the authority is chosen.
 */

export interface PushRegistrationRequest {
  readonly apnsToken: string
  readonly appId: string
  readonly deviceName: string
}

export interface PushRegistration {
  readonly deviceId: string
  readonly publicKey?: string
  /** Returned ONCE: it goes to the shared keychain group and nowhere else. */
  readonly privateKey: string
  readonly apiBaseUrl: string
  readonly accessToken?: string
}

export type PushRegistrationFailureReason = 'unreachable' | 'rejected' | 'unauthorized' | 'unsupported'

export interface PushRegistrationFailure {
  readonly ok: false
  readonly reason: PushRegistrationFailureReason
}

export type PushRegisterResult = { readonly ok: true; readonly registration: PushRegistration } | PushRegistrationFailure
export type PushUnregisterResult = { readonly ok: true } | PushRegistrationFailure

export interface PushRegistrationProvider {
  register(request: PushRegistrationRequest): Promise<PushRegisterResult>
  unregister(deviceId: string): Promise<PushUnregisterResult>
}
