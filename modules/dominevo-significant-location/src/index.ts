/**
 * iOS significant-location-change monitoring that survives a background relaunch (planning#1120).
 *
 * `expo-location` only uses significant-change to relaunch the app and delivers no position from it; this module
 * delivers each fix. Native code runs first at a relaunch, so a fix is queued on disk until JS drains it.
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

export interface DominevoSignificantLocationNative {
  /** Present (>= 1) only on a binary that has the monitor. */
  readonly significantChangeVersion?: number
  start(): Promise<void>
  stop(): Promise<void>
  isMonitoring(): Promise<boolean>
  /** Fixes queued while no JS listened, oldest first; the queue is empty afterwards. */
  drainFixes(): Promise<SignificantFix[]>
  addListener(event: 'onFix', listener: (fix: SignificantFix) => void): { remove(): void }
}

export default requireOptionalNativeModule<DominevoSignificantLocationNative>('DominevoSignificantLocation')
