/**
 * stream-aspect — the shape of the picture a camera is ACTUALLY sending.
 *
 * The overlay frame letterboxes the picture inside the player's box, and it
 * needs the picture's aspect to know where the bars are. Every surface lays out
 * for 16:9 (`DEFAULT_VIDEO_ASPECT`); a camera that is genuinely 4:3 or 21:9
 * says so in its first stream-debug sample (width × height of the decoded
 * video), and from then on the frame follows it.
 */
import { aspectOfSize } from './aspect-of.js'
import { useStreamDebugStore } from '../store/stream-debug-store.js'
import type { StreamDebugSample } from './stream-debug-sample.js'

/** The aspect the sample reports, or the 16:9 default when it reports none. */
export function aspectFromSample(sample: StreamDebugSample | null): number {
  return aspectOfSize(sample?.stats?.width, sample?.stats?.height)
}

/** This camera's picture aspect, following the player's latest sample. */
export function useStreamAspect(deviceId: number): number {
  return useStreamDebugStore((s) => aspectFromSample(s.samples[deviceId] ?? null))
}
