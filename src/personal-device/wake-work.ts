/**
 * The seconds of one wake (planning#1317). iOS gives about 10 s; a binary with the hold asks for more, usually about
 * 30 s, which is not promised. `over` says when the positions must be handed to iOS, however far the report got.
 */
import { log } from '../lib/logger.js'
import { loadTrailUpload, type TrailUploadNative } from './trail-upload-native.js'

/** Since the wake: the hand-over must have started by then. */
const HAND_OVER_BY_MS = 24_000
/** The same when iOS allows no more time: what a wake has anyway. */
const HAND_OVER_BY_UNHELD_MS = 8_000

export interface WakeWork {
  /** iOS lets the app run for longer than a wake has. */
  readonly held: boolean
  /** Never aborts where there is nobody to hand over to. */
  readonly over: AbortSignal
  /** One hand-over per wake: true the first time it is asked. */
  takeHandOver(): boolean
  end(): void
}

async function hold(native: TrailUploadNative): Promise<number | null> {
  try {
    return await native.beginWork()
  } catch {
    return null
  }
}

export async function beginWakeWork(startedAt: number, native: TrailUploadNative | null = loadTrailUpload()): Promise<WakeWork> {
  const over = new AbortController()
  let handedOver = false
  const takeHandOver = (): boolean => {
    const first = !handedOver
    handedOver = true
    return first
  }
  if (native === null) return { held: false, over: over.signal, takeHandOver, end: () => undefined }

  const expiring = native.addListener('onWorkExpiring', () => over.abort())
  const id = await hold(native)
  const by = startedAt + (id === null ? HAND_OVER_BY_UNHELD_MS : HAND_OVER_BY_MS)
  const timer = setTimeout(() => over.abort(), Math.max(0, by - Date.now()))
  return {
    held: id !== null,
    over: over.signal,
    takeHandOver,
    end: () => {
      clearTimeout(timer)
      expiring.remove()
      if (id === null) return
      native.endWork(id).catch((error: unknown) =>
        // iOS takes it back by itself when its time is over.
        log.warn('personal-device', 'the hold on the app could not be given back', { error: error instanceof Error ? error.message : String(error) }),
      )
    },
  }
}
