/** The browser's peer connection, as far as `dial-data-channel.ts` uses it. */
import { vi } from 'vitest'

export class FakeChannel extends EventTarget {
  readyState: RTCDataChannelState = 'connecting'
  binaryType = 'blob'
  bufferedAmount = 0
  readonly sent: unknown[] = []
  constructor(readonly label: string, readonly options: RTCDataChannelInit | undefined) {
    super()
  }
  send(data: unknown): void {
    if (this.readyState !== 'open') throw new Error('not open')
    this.sent.push(data)
  }
  close(): void {
    this.readyState = 'closing'
  }
  opens(): void {
    this.readyState = 'open'
    this.dispatchEvent(new Event('open'))
  }
  hears(data: unknown): void {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }
  closes(): void {
    this.readyState = 'closed'
    this.dispatchEvent(new Event('close'))
  }
}

export class FakePeer extends EventTarget {
  static made: FakePeer[] = []
  connectionState: RTCPeerConnectionState = 'new'
  readonly channels: FakeChannel[] = []
  readonly answers: unknown[] = []
  closed = 0
  constructor(readonly config: RTCConfiguration | undefined) {
    super()
    FakePeer.made.push(this)
  }
  createDataChannel(label: string, options?: RTCDataChannelInit): FakeChannel {
    const channel = new FakeChannel(label, options)
    this.channels.push(channel)
    return channel
  }
  createOffer = async (): Promise<RTCSessionDescriptionInit> => ({ type: 'offer', sdp: FakePeer.offer })
  setLocalDescription = async (): Promise<void> => undefined
  setRemoteDescription = async (answer: unknown): Promise<void> => void this.answers.push(answer)
  close(): void {
    this.closed += 1
  }
  fails(): void {
    this.connectionState = 'failed'
    this.dispatchEvent(new Event('connectionstatechange'))
  }
  static offer = 'the-offer'
}

export function installPeers(): void {
  FakePeer.made = []
  FakePeer.offer = 'the-offer'
  vi.stubGlobal('RTCPeerConnection', FakePeer)
}

export function lastPeer(): { readonly peer: FakePeer; readonly channel: FakeChannel } {
  const peer = FakePeer.made.at(-1)
  const channel = peer?.channels[0]
  if (peer === undefined || channel === undefined) throw new Error('nothing was dialled')
  return { peer, channel }
}
