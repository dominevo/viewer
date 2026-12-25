/**
 * iOS significant-location-change monitoring that survives a background relaunch (planning#1120).
 *
 * `expo-location` only uses significant-change to relaunch the app and delivers no position from it; this module
 * delivers each fix. Native code runs first at a relaunch, so a fix is queued on disk until JS drains it.
 *
 * With `backgroundUploadVersion` it also holds the app awake for a report, and hands one batch of positions to iOS,
 * which uploads it by itself when there is a network (planning#1317).
 *
 * OPTIONAL: `null` on Android, web and a binary built before the module existed. Importing never throws.
 */
import { requireOptionalNativeModule } from 'expo'

/** One position, as the OS took it. `timestamp` is epoch milliseconds; `accuracy` is negative when unknown. */
export interface SignificantFix {
  readonly latitude: number
  readonly longitude: number
  readonly accuracy: number
  readonly timestamp: number
}

/** One batch for iOS to upload. iOS keeps `token` (the access token, never the refresh token) until the upload ends. */
export interface TrailUploadRequest {
  /** Letters, digits and `-`, at most 64. */
  readonly uploadId: string
  readonly hubId: string
  /** https only. */
  readonly url: string
  readonly token: string
  readonly body: string
  /** How long iOS may try; two hours at most. */
  readonly seconds: number
}

/** `finished` without a `status` = it ended with no answer. The answer is as it came, and absent over 64 KB. */
export interface TrailUploadEntry {
  readonly uploadId: string
  readonly hubId: string
  readonly state: 'queued' | 'finished' | 'cancelled'
  readonly status?: number
  readonly answer?: string
  /** Epoch ms. */
  readonly finishedAt?: number
}

/** What a binary with `backgroundUploadVersion >= 1` has. */
export interface TrailUploadNative {
  /** Asks iOS not to suspend the app yet; the id to give back, or null when iOS refuses. */
  beginWork(): Promise<number | null>
  endWork(id: number): Promise<void>
  /** Gives back the hold native code took itself when a position woke the app. */
  releaseWake(): Promise<void>
  /** `false` = not begun: another one is there, or the request is not acceptable. */
  startUpload(request: TrailUploadRequest): Promise<boolean>
  /** The one upload there is; rejects while the phone cannot say (locked since it started). */
  readUpload(): Promise<TrailUploadEntry | null>
  /** Ends the upload for this hub, finished or not, and deletes all of it; resolves when it is gone. */
  cancelUpload(hubId: string): Promise<void>
  /** iOS will suspend the app in a moment. */
  addListener(event: 'onWorkExpiring', listener: () => void): { remove(): void }
}

export interface DominevoSignificantLocationNative extends Partial<Omit<TrailUploadNative, 'addListener'>> {
  /** Present (>= 1) only on a binary that has the monitor. */
  readonly significantChangeVersion?: number
  /** Present (>= 1) only on a binary that has the upload and the hold: see `TrailUploadNative`. */
  readonly backgroundUploadVersion?: number
  start(): Promise<void>
  stop(): Promise<void>
  isMonitoring(): Promise<boolean>
  /** Queued fixes, oldest first, left in place (a binary from before planning#1317 lacks it: use `drainFixes`). */
  peekFixes?(): Promise<SignificantFix[]>
  /** Removes the queued fixes taken at or before `through` (epoch ms). */
  discardFixes?(through: number): Promise<void>
  /** Fixes queued while no JS listened, oldest first; the queue is empty afterwards. */
  drainFixes(): Promise<SignificantFix[]>
  addListener(event: 'onFix', listener: (fix: SignificantFix) => void): { remove(): void }
  addListener(event: 'onWorkExpiring', listener: () => void): { remove(): void }
}

export default requireOptionalNativeModule<DominevoSignificantLocationNative>('DominevoSignificantLocation')
