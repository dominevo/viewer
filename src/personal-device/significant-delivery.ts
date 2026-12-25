/**
 * Feeds the native significant-change fixes into the report path (planning#1120).
 *
 * A background relaunch runs native code first, so fixes that arrived before JS listened are on disk: this attaches
 * the listener FIRST (a fix from now on is handed over, not queued) and then reads the queue.
 *
 * ALL of them go into the trail on disk (`trail-store.ts`), and only then is the native queue trimmed and a report
 * asked for (planning#1317): nothing here depends on a send that works. A binary without `peekFixes` drains instead.
 *
 * Native code holds the app awake from the moment a position wakes it; that hold is given back here once the report is
 * done, whatever came of it (a report under way has a hold of its own, `wake-work.ts`).
 */
import type { RawFix } from './fix.js'
import type { SignificantLocationModule } from './native.js'
import { trailUploadNativeOf } from './trail-upload-native.js'
import { wakeStartedAt } from './wake-clock.js'

type Native = NonNullable<SignificantLocationModule>
type NativeFix = Awaited<ReturnType<Native['drainFixes']>>[number]

export interface SignificantHandlers {
  /** Write the fixes to disk; `false` = not done, the native queue must keep them. */
  readonly keep: (fixes: readonly RawFix[]) => Promise<boolean>
  /** Ask for a report of what is on disk, for the wake that began at `startedAt`. */
  readonly send: (startedAt: number) => Promise<void>
  readonly onError: (error: unknown) => void
}

function rawFix(fix: NativeFix): RawFix {
  return { latitude: fix.latitude, longitude: fix.longitude, accuracy: fix.accuracy >= 0 ? fix.accuracy : null, timestamp: fix.timestamp }
}

export async function attachSignificantDelivery(native: Native, { keep, send, onError }: SignificantHandlers): Promise<void> {
  const upload = trailUploadNativeOf(native)
  const release = async (): Promise<void> => upload?.releaseWake()
  native.addListener('onFix', (fix: NativeFix) => {
    const startedAt = wakeStartedAt()
    void keep([rawFix(fix)])
      .then(() => send(startedAt))
      .finally(release)
      .catch(onError)
  })
  const startedAt = wakeStartedAt()
  try {
    const { peekFixes, discardFixes } = native
    if (peekFixes === undefined || discardFixes === undefined) {
      const drained = await native.drainFixes()
      if (drained.length === 0) return
      await keep(drained.map(rawFix))
    } else {
      const queued = await peekFixes.call(native)
      if (queued.length === 0) return
      // In arrival order, not time order (a visit carries its arrival or departure date).
      const newest = Math.max(...queued.map((fix) => fix.timestamp))
      if (await keep(queued.map(rawFix))) await discardFixes.call(native, newest)
    }
    await send(startedAt)
  } catch (error: unknown) {
    onError(error)
  } finally {
    await release().catch(onError)
  }
}
