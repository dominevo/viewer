/**
 * The player page mounted as a host mounts it, with the real player, signaling hook and intercom inside. Faked: the hub
 * client, the browser's WebRTC and media, and the native bridge.
 */
import { act, cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { vi } from 'vitest'
import { EmbedPlayerPage } from '../EmbedPlayerPage'
import { answers, hubs } from './fake-hub'

export type HostMessage = Record<string, unknown>

/** Everything the page said to its host, in order. */
export const said: HostMessage[] = []

export class FakeChannel extends EventTarget {
  readyState = 'connecting'
  readonly sent: string[] = []
  send(data: string): void {
    this.sent.push(data)
  }
  open(): void {
    this.readyState = 'open'
    this.dispatchEvent(new Event('open'))
  }
  hubSays(message: object): void {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }))
  }
}

export class FakePeer extends EventTarget {
  static all: FakePeer[] = []
  iceConnectionState = 'new'
  connectionState = 'new'
  signalingState = 'stable'
  localDescription: { sdp: string } | null = null
  readonly channels: FakeChannel[] = []
  closed = false
  oniceconnectionstatechange: (() => void) | null = null
  ontrack: ((event: object) => void) | null = null
  constructor() {
    super()
    FakePeer.all.push(this)
  }
  addTransceiver(): object {
    return {}
  }
  addTrack(): object {
    return {}
  }
  createDataChannel(): FakeChannel {
    const channel = new FakeChannel()
    this.channels.push(channel)
    return channel
  }
  createOffer = async (): Promise<object> => ({ type: 'offer', sdp: 'v=0' })
  createAnswer = async (): Promise<object> => ({ type: 'answer', sdp: 'v=0' })
  setLocalDescription = async (): Promise<void> => {
    this.localDescription = { sdp: 'v=0' }
  }
  setRemoteDescription = async (): Promise<void> => undefined
  addIceCandidate = async (): Promise<void> => undefined
  getStats = async (): Promise<Map<string, unknown>> => new Map()
  getReceivers = (): unknown[] => []
  getTransceivers = (): unknown[] => []
  close(): void {
    this.closed = true
    this.connectionState = 'closed'
    this.signalingState = 'closed'
  }
  /** The connection comes up, and its picture's track arrives. */
  connect(): void {
    this.ontrack?.({ track: new FakeTrack('video'), streams: [] })
    this.iceConnectionState = 'connected'
    this.connectionState = 'connected'
    this.oniceconnectionstatechange?.()
    this.dispatchEvent(new Event('iceconnectionstatechange'))
    this.dispatchEvent(new Event('connectionstatechange'))
  }
}

export class FakeTrack extends EventTarget {
  enabled = true
  readyState = 'live'
  constructor(readonly kind: string) {
    super()
  }
  stop(): void {
    this.readyState = 'ended'
  }
}

export class FakeStream extends EventTarget {
  constructor(private readonly tracks: FakeTrack[] = []) {
    super()
  }
  addTrack(track: FakeTrack): void {
    this.tracks.push(track)
  }
  getTracks = (): FakeTrack[] => [...this.tracks]
  getAudioTracks = (): FakeTrack[] => this.tracks.filter((t) => t.kind === 'audio')
  getVideoTracks = (): FakeTrack[] => this.tracks.filter((t) => t.kind === 'video')
}

/** What the page's host sees and says. */
export const host = {
  cameras: (): unknown[] =>
    said.filter((m) => m.type === 'pageCamera').map((m) => [m.request, m.deviceId]),
  takeCamera: (value: unknown): void => act(() => window.__dominevoEmbedPage?.takeCamera(value)),
  giveBackCamera: (request: string): void => act(() => window.__dominevoEmbedPage?.giveBackCamera({ request })),
}

export const HUB = 'https://hub.test'
export const TOKEN = 'secret-token'

export function config(deviceId: number, more: object = {}): object {
  return { serverUrl: HUB, token: TOKEN, deviceId, target: { kind: 'adaptive' }, muted: true, stats: false, ...more }
}

/** Long enough for a chain of questions to the hub, each answered in a later task; then `ms` more. */
export const settle = (ms = 0): Promise<void> =>
  act(async () => {
    for (let task = 0; task < 20; task++) await vi.advanceTimersByTimeAsync(1)
    await vi.advanceTimersByTimeAsync(ms)
  })

export function videoElement(): HTMLVideoElement {
  const video = document.querySelector('video')
  if (video === null) throw new Error('no player on the page')
  return video
}

export const newestPeer = (): FakePeer => {
  const peer = FakePeer.all.at(-1)
  if (peer === undefined) throw new Error('no connection was made')
  return peer
}

export async function openPage(loadedWith: object): Promise<void> {
  window.__DOMINEVO_EMBED__ = loadedWith
  render(createElement(EmbedPlayerPage))
  await settle()
}

/** The camera on the page plays, with its control channel open. */
export async function playing(): Promise<FakeChannel> {
  await settle()
  const peer = newestPeer()
  await act(async () => peer.connect())
  const channel = peer.channels[0]
  if (channel === undefined) throw new Error('no control channel')
  act(() => channel.open())
  await settle()
  return channel
}

/** A browser's timer handles are numbers, and the page relies on it; the fake ones are objects. */
function numberTheIntervals(): void {
  const start = globalThis.setInterval
  vi.stubGlobal('setInterval', (run: () => void, ms?: number) => Number(start(run, ms)))
}

export function installBrowser(): void {
  vi.useFakeTimers()
  numberTheIntervals()
  said.length = 0
  hubs.length = 0
  FakePeer.all = []
  answers.clear()
  answers.set('webrtcSession.handleOffer', (input) => ({
    sessionId: `session-${String(Reflect.get(Object(input), 'deviceId'))}`,
    sdpAnswer: 'v=0',
  }))
  answers.set('webrtcSession.listStreams', () => [])
  vi.stubGlobal('RTCPeerConnection', FakePeer)
  vi.stubGlobal('MediaStream', FakeStream)
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }))
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })))
  vi.stubGlobal('ReactNativeWebView', { postMessage: (raw: string) => void said.push(JSON.parse(raw)) })
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
  Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', { configurable: true, writable: true, value: null })
}

export function removeBrowser(): void {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Reflect.deleteProperty(HTMLMediaElement.prototype, 'srcObject')
  delete window.__DOMINEVO_EMBED__
}
