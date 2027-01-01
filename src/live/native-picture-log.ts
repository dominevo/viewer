/**
 * native-picture-log: one `live:picture` line per opening of the native live picture (planning#1794). No address, ticket
 * or offer is part of it.
 */
import { measurePlayer, type PlayerMeasure } from '../../modules/live-picture/src/measure'
import { log } from '../lib/logger.js'

export const LIVE_PICTURE_SCOPE = 'live:picture'
/** The line waits this long after the first picture, for delays of the bridge to be known. */
export const LINE_AFTER_MS = 5_000

export interface NativePictureOpening {
  pageReady(): void
  firstPicture(): void
  bridge(sentAtMs: number): void
  served(served: string | null): void
  ended(reason: string): void
  /** The opening is over. Writes the line, once. */
  close(): void
}

export function openNativePictureLine(deviceId: number, now: () => number = Date.now): NativePictureOpening {
  const startedAt = now()
  const measure: PlayerMeasure = measurePlayer('native', startedAt)
  let pageReadyMs: number | null = null
  let served: string | null = null
  let ended: string | null = null
  let isWritten = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const write = (): void => {
    clearTimeout(timer)
    if (isWritten) return
    isWritten = true
    const { firstPictureMs, bridgeMedianMs, bridgeWorstMs, bridgeSamples } = measure.numbers()
    log.info(LIVE_PICTURE_SCOPE, 'native live picture', {
      deviceId, firstPictureMs, pageReadyMs, bridgeMedianMs, bridgeWorstMs, bridgeSamples, served, ended,
    })
  }
  return {
    pageReady: () => {
      pageReadyMs ??= now() - startedAt
    },
    firstPicture: () => {
      if (measure.numbers().firstPictureMs !== null) return
      measure.firstPicture(now())
      if (!isWritten) timer = setTimeout(write, LINE_AFTER_MS)
    },
    bridge: (sentAtMs) => measure.bridge(sentAtMs, now()),
    served: (word) => {
      served = word
    },
    ended: (reason) => {
      ended = reason
      write()
    },
    close: write,
  }
}
