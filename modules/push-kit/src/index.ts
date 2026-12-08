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

export interface PendingIntent {
  /** Where to go; absent means "just open the app". */
  readonly url?: string
  readonly notificationId?: string
  /** The system request identifier of the notification that wrote it. */
  readonly requestIdentifier?: string
  /** Epoch milliseconds the intent was written. */
  readonly at: number
}

export type NativeLogLevel = 'info' | 'warn' | 'error'
export type NativeLogSource = 'app' | 'nse' | 'nce'

/** One already-redacted line the app, the service extension or the content extension logged natively. */
export interface NativeLogEntry {
  readonly id: string
  /** Order within its source; a reader's cursor. Never reused. */
  readonly seq: number
  /** Epoch milliseconds. */
  readonly ts: number
  readonly level: NativeLogLevel
  readonly tag: string
  readonly message: string
  readonly metadata?: Readonly<Record<string, string>>
  readonly source: NativeLogSource
}

interface PushKitNative {
  /** Absent on a binary built before the native log store existed. */
  readLogs?(source: NativeLogSource, afterSeq: number, limit: number | null): Promise<NativeLogEntry[]>
  /** Absent on a binary built before the intent store existed. */
  consumePendingIntent?(): Promise<PendingIntent | null>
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

/**
 * The destination an extension or the native delegate stored when a
 * notification was tapped. Read AND removed: every intent is returned once.
 * Null when there is none, when it went stale, and on a binary without it.
 */
export async function consumePendingIntent(): Promise<PendingIntent | null> {
  if (native === null || typeof native.consumePendingIntent !== 'function') return null
  return (await native.consumePendingIntent()) ?? null
}

/**
 * One source's native log entries with `seq` greater than `afterSeq`, in order (at most `limit`).
 * Reading does not remove them: the caller keeps one cursor per source. Empty without the module.
 */
export async function readLogs(source: NativeLogSource, afterSeq: number, limit?: number): Promise<NativeLogEntry[]> {
  if (native === null || typeof native.readLogs !== 'function') return []
  return (await native.readLogs(source, afterSeq, limit ?? null)) ?? []
}
