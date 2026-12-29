/**
 * opening-words: how an opening went, in the closed words of `src/live/live-open-report.ts`. The host checks them
 * again.
 */
import type { OpeningReport } from '@dominevo/ui-library/media-player'
import type { ChannelSetUp } from './dial-data-channel'
import { type DrawnHow, drawnHowOf, NOTHING_KNOWN } from '../../../src/live/live-open-report'

/** From a codec string (`avc1.640028`, `hvc1.1.6.L120.90`) or a MIME type (`video/H265`). */
export function codecWord(codec: string | null): 'h264' | 'h265' | null {
  if (codec === null) return null
  if (/^avc[13]\.|h264$/i.test(codec)) return 'h264'
  return /^h(vc|ev)1\.|h265$/i.test(codec) ? 'h265' : null
}

/** @param setUp of the last data channel. It is no part of an opening that found one open. */
export function howOfMedia(opening: OpeningReport, setUp: ChannelSetUp | null): DrawnHow {
  const took = opening.carrier === 'datachannel' && opening.warmConnection === false ? setUp : null
  return (
    drawnHowOf({
      ...opening,
      codec: codecWord(opening.codec),
      channelOfferMs: took?.offerMs,
      channelAnswerMs: took?.answerMs,
      channelOpenMs: took?.openMs,
    }) ?? NOTHING_KNOWN
  )
}

/** The one thing WebRTC says about its picture that both can be compared by. */
export function howOfPeer(peer: RTCPeerConnection | null): DrawnHow {
  try {
    const receiver = peer?.getReceivers().find(({ track }) => track.kind === 'video')
    return { ...NOTHING_KNOWN, codec: codecWord(receiver?.getParameters().codecs[0]?.mimeType ?? null) }
  } catch {
    // Not every browser lets a receiver say it.
    return NOTHING_KNOWN
  }
}
