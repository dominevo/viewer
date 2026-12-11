/**
 * Feeds the native significant-change fixes into the report path (planning#1120).
 *
 * A background relaunch runs native code first, so fixes that arrived before JS listened are on disk: this attaches
 * the listener FIRST (a fix from now on is handed over, not queued) and then drains the queue. Only the newest of
 * the queued fixes is reported — the hub wants where the phone is now, and its spacing would refuse the rest.
 */
import type { RawFix } from './build-report.js'
import type { SignificantLocationModule } from './native.js'

type Native = NonNullable<SignificantLocationModule>

function rawFix(fix: { latitude: number; longitude: number; accuracy: number; timestamp: number }): RawFix {
  return { latitude: fix.latitude, longitude: fix.longitude, accuracy: fix.accuracy >= 0 ? fix.accuracy : null, timestamp: fix.timestamp }
}

export async function attachSignificantDelivery(
  native: Native,
  handle: (fix: RawFix) => Promise<void>,
  onError: (error: unknown) => void,
): Promise<void> {
  const deliver = (fix: Parameters<typeof rawFix>[0]): void => {
    void handle(rawFix(fix)).catch(onError)
  }
  native.addListener('onFix', deliver)
  try {
    const queued = await native.drainFixes()
    const newest = queued[queued.length - 1]
    if (newest !== undefined) deliver(newest)
  } catch (error: unknown) {
    onError(error)
  }
}
