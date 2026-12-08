/**
 * The JS side of the push kit (planning#957). It writes the device
 * registration into the keychain group shared with the notification
 * extensions, and reads back the flag an extension sets when it could not
 * open a notification. Nothing calls it yet: the registration flow comes with
 * the registration seam.
 *
 * iOS only. `native` is null on Android, web and in a binary built before the
 * module existed (an OTA reaching an older build): every function then does
 * nothing, and importing this file never throws.
 */
import { requireOptionalNativeModule } from 'expo'

export interface PushRegistration {
  /** The device private key, exactly as the hub returned it. */
  readonly privateKeyPem: string
  /** Where an extension may call the notification API (only with a token). */
  readonly apiEndpoint?: string
  /** Bearer token for the API actions. Absent: those buttons are not shown. */
  readonly accessToken?: string
}

export type DecryptionFailureReason = 'missing-key' | 'decrypt-failed'

export interface DecryptionFailure {
  readonly reason: DecryptionFailureReason
  /** Epoch milliseconds. */
  readonly at: number
}

interface PushKitNative {
  writeRegistration(registration: PushRegistration): Promise<void>
  clearRegistration(): Promise<void>
  readDecryptionFailure(): Promise<DecryptionFailure | null>
}

const native = requireOptionalNativeModule<PushKitNative>('PushKit')

/** True when this binary carries the module. */
export const isPushKitAvailable = native !== null

/** Replaces the whole registration; an omitted optional removes its old value. */
export async function writeRegistration(registration: PushRegistration): Promise<void> {
  await native?.writeRegistration(registration)
}

/** Sign-out: removes the key, the token and the endpoint. */
export async function clearRegistration(): Promise<void> {
  await native?.clearRegistration()
}

/** The last time an extension could not open a notification, or null. */
export async function readDecryptionFailure(): Promise<DecryptionFailure | null> {
  return (await native?.readDecryptionFailure()) ?? null
}
