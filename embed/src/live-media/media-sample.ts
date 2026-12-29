/**
 * media-sample: the once-a-second numbers of a picture that came over the media connection, in the shape the host
 * already reads from the WebRTC player (`src/live/stream-debug-sample.ts`). What only a peer connection can measure is
 * unknown, never zero.
 */
import type { OpenedPicture } from '@dominevo/ui-library/media-player'
import type { StreamDebugSample, StreamDebugServer } from '../../../src/live/stream-debug-sample'
import { codecWord } from './opening-words'

export interface FrameCount {
  readonly at: number
  readonly total: number
}

export function countOf(video: HTMLVideoElement, at: number): FrameCount {
  return { at, total: video.getVideoPlaybackQuality().totalVideoFrames }
}

/** What the hub said of the picture on the screen, for the same readers. `null`: nothing yet. */
function servedOf(picture: OpenedPicture | null): StreamDebugServer | null {
  if (picture === null) return null
  return {
    alive: true,
    servedTier: picture.served,
    adaptive: picture.auto !== null,
    camStreamId: null,
    sourceKind: 'unknown',
    ingestNodeId: null,
    egressLeg: picture.codecPath === 'converted' ? 'transcode' : 'copy',
    lastDecision: null,
    climbHold: null,
  }
}

export function mediaSample(
  video: HTMLVideoElement,
  codec: string | null,
  picture: OpenedPicture | null,
  before: FrameCount,
  now: FrameCount,
): StreamDebugSample {
  const { totalVideoFrames, droppedVideoFrames } = video.getVideoPlaybackQuality()
  const frames = now.total - before.total
  const seconds = (now.at - before.at) / 1000
  // A new element, or a new stream in it, counts from zero again.
  const isCounted = frames >= 0 && seconds > 0
  return {
    at: now.at,
    verdict: isCounted && frames > 0 ? 'decoding' : 'unknown',
    sessionId: null,
    stats: {
      at: now.at,
      width: video.videoWidth || null,
      height: video.videoHeight || null,
      fps: isCounted ? frames / seconds : null,
      codec: codecWord(codec)?.toUpperCase() ?? null,
      framesDecoded: totalVideoFrames,
      framesDropped: droppedVideoFrames,
      freezeCount: null,
      totalFreezeMs: null,
      pliCount: null,
      nackCount: null,
      packetsLost: null,
      lossPercent: null,
      jitterMs: null,
      rttMs: null,
      candidatePairType: null,
      candidateProtocol: null,
      iceConnectionState: null,
      dtlsState: null,
      window: null,
    },
    server: servedOf(picture),
    serverError: null,
    serverWired: true,
  }
}
