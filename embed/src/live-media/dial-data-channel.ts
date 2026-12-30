/**
 * dial-data-channel: a WebRTC data channel as the carrier of the media connection (planning#1368), with the contract of
 * the library's `dialWebSocket`, so nothing above it knows the difference.
 *
 * One channel, in order and without loss, and nothing else: no media, no camera, no microphone, no server that would
 * find an address. The hub's answer has all its addresses, and it reads none of ours, so the offer is sent as it is made
 * and no candidate follows. A channel has no close code: only the protocol's `bye` says why it ended.
 */
import type { HubLinkDeps } from '@dominevo/ui-library/media-player'
import { CHANNEL_OFFER_MAX_CHARS } from '../../../src/live/page-channel'

/** `MEDIA_SUBPROTOCOL` and `MEDIA_CHANNEL_OPEN_MAX_MS` of `@dominevo/types/media-protocol`; a spec holds them together. */
export const CHANNEL_LABEL = 'dominevo.media.v1'
export const CHANNEL_OPEN_MAX_MS = 10_000

export type DialCarrier = NonNullable<ReturnType<HubLinkDeps['dialerOf']>>
type CarrierEvents = Parameters<DialCarrier>[0]
type MediaCarrier = ReturnType<DialCarrier>

/** Milliseconds from the start of the set-up. */
export interface ChannelSetUp {
  readonly offerMs: number
  readonly answerMs: number
  readonly openMs: number
}

export interface ChannelDial {
  /** Gives the offer to the hub. `null`: refused. */
  readonly ask: (offer: string) => Promise<string | null>
  readonly onOpen: (setUp: ChannelSetUp) => void
}

/** For the last message to leave, and the hub to close its side. */
export const CLOSE_GRACE_MS = 3_000

export function dialDataChannel({ ask, onOpen }: ChannelDial, events: CarrierEvents): MediaCarrier {
  const began = performance.now()
  const since = (): number => Math.round(performance.now() - began)
  const peer = new RTCPeerConnection({ iceServers: [] })
  const channel = peer.createDataChannel(CHANNEL_LABEL)
  channel.binaryType = 'arraybuffer'
  let waiting: readonly (string | Uint8Array<ArrayBuffer>)[] = []
  let isOver = false
  let offerMs = 0
  let answerMs = 0

  const end = (): void => {
    if (isOver) return
    isOver = true
    clearTimeout(timer)
    waiting = []
    peer.close()
    // As a socket does: who closed it has said why before it hears of the end.
    queueMicrotask(() => events.closed(null))
  }
  let timer = setTimeout(end, CHANNEL_OPEN_MAX_MS)

  const give = (data: string | Uint8Array<ArrayBuffer>): void => {
    try {
      if (typeof data === 'string') channel.send(data)
      else channel.send(data)
    } catch {
      // Its buffer is full, or it closed in this moment. What is lost cannot be made good on it.
      end()
    }
  }

  channel.addEventListener('open', () => {
    if (isOver) return
    clearTimeout(timer)
    onOpen({ offerMs, answerMs, openMs: since() })
    const first = waiting
    waiting = []
    first.forEach(give)
  })
  channel.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
    if (typeof data === 'string') events.message(data)
    else if (data instanceof ArrayBuffer) events.message(new Uint8Array(data))
  })
  channel.addEventListener('close', end)
  peer.addEventListener('connectionstatechange', () => {
    if (peer.connectionState === 'failed') end()
  })

  const setUp = async (): Promise<void> => {
    const offer = await peer.createOffer()
    await peer.setLocalDescription(offer)
    const { sdp = '' } = offer
    if (isOver) return
    if (sdp === '' || sdp.length > CHANNEL_OFFER_MAX_CHARS) return end()
    offerMs = since()
    const answer = await ask(sdp)
    if (isOver) return
    if (answer === null) return end()
    answerMs = since()
    await peer.setRemoteDescription({ type: 'answer', sdp: answer })
  }
  setUp().catch(end)

  return {
    kind: 'datachannel',
    get waitingBytes() {
      return channel.bufferedAmount
    },
    send: (data) => {
      if (isOver) return
      if (channel.readyState === 'connecting') waiting = [...waiting, data]
      else if (channel.readyState === 'open') give(data)
    },
    close: () => {
      if (isOver || channel.readyState === 'closing') return
      if (channel.readyState !== 'open') return end()
      // What was said last still leaves: closing the peer would drop it.
      channel.close()
      timer = setTimeout(end, CLOSE_GRACE_MS)
    },
  }
}
