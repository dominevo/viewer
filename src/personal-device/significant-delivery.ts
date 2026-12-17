/**
 * Feeds the native significant-change fixes into the report path (planning#1120).
 *
 * A background relaunch runs native code first, so fixes that arrived before JS listened are on disk: this attaches
 * the listener FIRST (a fix from now on is handed over, not queued) and then reads the queue. Only the newest of
 * the queued fixes is reported — the hub wants where the phone is now, and its spacing would refuse the rest.
 *
 * The queue is read in place and trimmed only after a SETTLED report (planning#1317): a send that failed leaves it
 * intact, so the batch wire of a later phase still has every fix. A binary without `peekFixes` drains instead.
 */
import type { RawFix } from './build-report.js'
import type { SignificantLocationModule } from './native.js'

type Native = NonNullable<SignificantLocationModule>

function rawFix(fix: { latitude: number; longitude: number; accuracy: number; timestamp: number }): RawFix {
  return { latitude: fix.latitude, longitude: fix.longitude, accuracy: fix.accuracy >= 0 ? fix.accuracy : null, timestamp: fix.timestamp }
}

/** The queue is in arrival order, not time order (a visit carries its arrival or departure date): newest = max timestamp. */
function newestOf<T extends { timestamp: number }>(fixes: readonly T[]): T | undefined {
  return fixes.reduce<T | undefined>((best, fix) => (best === undefined || fix.timestamp > best.timestamp ? fix : best), undefined)
}

export async function attachSignificantDelivery(
  native: Native,
  /** Resolves `true` once the fix is settled (sent or deliberately not sent), `false` when it should be retried. */
  handle: (fix: RawFix) => Promise<boolean>,
  onError: (error: unknown) => void,
): Promise<void> {
  const deliver = (fix: Parameters<typeof rawFix>[0]): void => {
    void handle(rawFix(fix)).catch(onError)
  }
  const deliverQueued = async (fix: Parameters<typeof rawFix>[0], discard: () => Promise<void>): Promise<void> => {
    const settled = await handle(rawFix(fix)).catch((error: unknown) => {
      onError(error)
      return false
    })
    if (settled) await discard()
  }
  native.addListener('onFix', deliver)
  try {
    const { peekFixes, discardFixes } = native
    if (peekFixes === undefined || discardFixes === undefined) {
      const newest = newestOf(await native.drainFixes())
      if (newest !== undefined) deliver(newest)
      return
    }
    const newest = newestOf(await peekFixes.call(native))
    if (newest !== undefined) await deliverQueued(newest, () => discardFixes.call(native, newest.timestamp))
  } catch (error: unknown) {
    onError(error)
  }
}
