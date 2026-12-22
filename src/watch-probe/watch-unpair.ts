import { Platform } from 'react-native'
import { log } from '../lib/logger.js'
import { WATCH_PROBE_SCOPE } from './watch-probe-model.js'

/**
 * Tells the Apple Watch to forget the hub this phone knows as `hubKey` (planning#1391): a hub removed on the phone must
 * not stay paired on the watch. iOS only, best effort: no watch, no native module or a refused queue is not an error
 * for the removal that triggered it.
 */
export async function unpairWatchHub(hubKey: string): Promise<void> {
  if (Platform.OS !== 'ios') return
  try {
    const kit = await import('dominevo-push-kit')
    await kit.sendWatchUnpair(hubKey)
  } catch (error: unknown) {
    log.warn(WATCH_PROBE_SCOPE, `watch unpair not queued: ${error instanceof Error ? error.message : 'unknown error'}`)
  }
}
