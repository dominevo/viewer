/**
 * planning#1368 — which player draws a camera, mounted: the hub's media connection when the host offers it, the WebRTC
 * player in every other case, and never both. The WebRTC player is the real one; the media player is held here, so a
 * spec can say what it says. What it does by itself is specified in the library.
 */
import { act } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  config,
  FakePeer,
  host,
  installBrowser,
  newestPeer,
  openPage,
  playing,
  removeBrowser,
  said,
  settle,
  TOKEN,
  videoElement,
} from './player-page-harness'

interface HeldPlayer {
  readonly camera: number
  readonly quality: string
  readonly reconnectSignal: number
  readonly isAsked?: boolean
  readonly posterUrl?: string
  readonly isMuted?: boolean
  readonly onSound?: (news: object) => void
  readonly onVideoElement: (video: HTMLVideoElement | null) => void
  readonly onSession: (session: object | null) => void
  readonly onState: (state: object) => void
  readonly onServed: (picture: object) => void
  readonly onClimb: (report: object) => void
  readonly onTrouble: (trouble: object) => void
  readonly onHandOver: (reason: string, detail: string | null, report: object) => void
}
type HeldHub = { readonly url: string; readonly onHubWord?: (word: { hubUrl: string; features: 'auto'[] }) => void }
const held = vi.hoisted(() => ({ props: null as HeldPlayer | null, isReal: false, hub: null as HeldHub | null }))

vi.mock('@dominevo/sdk', async (original) => {
  const { fakeSystem } = await import('./fake-hub')
  return { ...(await original<object>()), createSystem: fakeSystem }
})
vi.mock('@dominevo/ui-library/media-player', async (original) => {
  const real = await original<typeof import('@dominevo/ui-library/media-player')>()
  const { useEffect } = await import('react')
  function Held(props: HeldPlayer) {
    held.props = props
    useEffect(
      () => () => {
        held.props = null
      },
      [],
    )
    return createElement('video', { ref: props.onVideoElement, 'data-player': 'media' })
  }
  return {
    ...real,
    HubLink: class extends real.HubLink {
      constructor(...[deps, url]: ConstructorParameters<typeof real.HubLink>) {
        super(deps, url)
        held.hub = { url, onHubWord: deps.onHubWord }
      }
    },
    MediaLivePlayer: (props: Parameters<typeof real.MediaLivePlayer>[0] & HeldPlayer) =>
      held.isReal ? createElement(real.MediaLivePlayer, props) : createElement(Held, props),
  }
})

const A = 7
const B = 8
const OPENING = {
  connectedMs: 40, warmConnection: false, carrier: 'websocket', openedMs: 60, firstPictureMs: 90, drawnMs: 120,
  codec: 'hvc1.1.6.L120.90', codecPath: 'as-is', reduced: null, served: 'low', attach: 'current-gop',
  waitedFor: null, mediaSource: 'managed',
}

beforeEach(() => {
  installBrowser()
  held.props = null
  held.isReal = false
  held.hub = null
  mutes = []
  // jsdom has none of these, and counts no frames.
  URL.createObjectURL = () => 'blob:picture'
  URL.revokeObjectURL = () => undefined
  vi.stubGlobal('MediaSource', class extends EventTarget { static isTypeSupported = (): boolean => true })
  Object.defineProperty(HTMLVideoElement.prototype, 'getVideoPlaybackQuality', {
    configurable: true,
    value: () => ({ totalVideoFrames: 0, droppedVideoFrames: 0 }),
  })
})
afterEach(removeBrowser)

const media = (deviceId = A, more: object = {}): object =>
  config(deviceId, { media: true, target: { kind: 'profile', profile: 'mid' }, ...more })

const player = (): HeldPlayer => {
  if (held.props === null) throw new Error('the media player is not on the page')
  return held.props
}

/** What the session of the media player was told. */
let mutes: boolean[] = []

/** The media player as the library behaves: told to hand over, it says so once, with the report. */
function shows(): void {
  const props = player()
  act(() => {
    props.onSession({
      opening: OPENING,
      shownCodec: OPENING.codec,
      setQuality: () => undefined,
      setMuted: (isMuted: boolean) => void mutes.push(isMuted),
      handOver: (reason: string, detail: string | null) => props.onHandOver(reason, detail, OPENING),
    })
    props.onServed({ served: 'low' })
    props.onState({ state: 'playing' })
  })
}

/** The hub answers the page's connection. */
function hubSaysOnThePage(features: 'auto'[]): void {
  if (held.hub === null) throw new Error('the page has no connection')
  held.hub.onHubWord?.({ hubUrl: held.hub.url, features })
}

const transports = (): unknown[] =>
  said.filter((m) => m.step === 'transport').map((m) => [m.deviceId, m.transport, m.fallback])
const transportLogs = (): unknown[] => said.filter((m) => m.type === 'log' && m.scope === 'transport')
const videos = (): number => document.querySelectorAll('video').length
const isMedia = (): boolean => videoElement().dataset.player === 'media'
const controls = (): NonNullable<typeof window.__dominevoEmbed> => {
  if (window.__dominevoEmbed === undefined) throw new Error('no controls')
  return window.__dominevoEmbed
}

describe('a page that was not offered the media connection', () => {
  it('draws the WebRTC player, asks for no ticket and says nothing of transports', async () => {
    await openPage(config(A))
    await playing()
    act(() => controls().setMuted(false))
    act(() => controls().pictureInPictureRefused())
    await settle(5_000)
    expect(held.props).toBeNull()
    expect(videos()).toBe(1)
    expect(FakePeer.all).toHaveLength(1)
    expect(said.filter((m) => m.type === 'ticketRequest')).toEqual([])
    expect(transports()).toEqual([])
    expect(transportLogs()).toEqual([])
  })
})

describe('a page that was offered it', () => {
  it('draws the media player and makes no peer connection', async () => {
    await openPage(media())
    shows()
    await settle(5_000)
    expect(isMedia()).toBe(true)
    expect(videos()).toBe(1)
    expect(player()).toMatchObject({ camera: A, quality: 'mid' })
    expect(FakePeer.all).toEqual([])
    expect(transports()).toEqual([[A, 'media', null]])
    // The host forgets what it heard before `ready`.
    expect(said.filter((m) => m.type === 'liveOpen').map((m) => m.step)).toEqual(['ready', 'transport', 'connected'])
  })

  it.each([
    ['command', { initialSeekMs: 1_700_000_000_000 }],
    ['insecure-address', { serverUrl: 'http://hub.test' }],
    ['automatic-quality', { target: { kind: 'adaptive' }, hubFeatures: [] }],
  ])('opens on WebRTC from the start: %s', async (reason, more) => {
    await openPage(media(A, more))
    await settle()
    expect(held.props).toBeNull()
    expect(videos()).toBe(1)
    expect(newestPeer().closed).toBe(false)
    expect(transports()).toEqual([[A, 'webrtc', reason]])
  })

  it.each([
    ['talk', () => controls().setMic(true)],
    ['picture-in-picture', () => controls().pictureInPictureRefused()],
    ['command', () => controls().startLiveCapture()],
  ])('goes to WebRTC once, and stays: %s', async (reason, ask) => {
    await openPage(media())
    shows()
    act(ask)
    await playing()
    expect(held.props).toBeNull()
    expect(isMedia()).toBe(false)
    expect(videos()).toBe(1)
    expect(FakePeer.all.filter((peer) => !peer.closed)).toHaveLength(1)
    expect(transports()).toEqual([
      [A, 'media', null],
      [A, 'webrtc', reason],
    ])
    expect(transportLogs()).toEqual([
      expect.objectContaining({ data: expect.objectContaining({ deviceId: A, reason, hadPicture: true }) }),
    ])
    act(() => controls().setMuted(true))
    await settle(5_000)
    expect(isMedia()).toBe(false)
  })

  it('plays automatic quality on a hub that decides it, and on one that has said nothing yet', async () => {
    const AUTO = { target: { kind: 'adaptive' } }
    await openPage(media(A, { ...AUTO, hubFeatures: ['auto'] }))
    expect(player()).toMatchObject({ camera: A, quality: 'auto' })
    host.takeCamera({ request: 'r1', config: media(B, { ...AUTO, serverUrl: 'https://other.test' }) })
    await settle()
    expect(player()).toMatchObject({ camera: B, quality: 'auto' })
    expect(FakePeer.all).toEqual([])
    expect(transports()).toEqual([[A, 'media', null], [B, 'media', null]])
  })

  it('goes to WebRTC when a hub that had said nothing turns out to have no automatic quality', async () => {
    await openPage(media(A, { target: { kind: 'adaptive' } }))
    shows()
    act(() => hubSaysOnThePage([]))
    await playing()
    expect(isMedia()).toBe(false)
    expect(transports()).toEqual([[A, 'media', null], [A, 'webrtc', 'automatic-quality']])
    expect(said.filter((m) => m.type === 'hubWord')).toEqual([{ type: 'hubWord', features: [] }])
  })

  it('asks a hub without automatic quality again while the view is on WebRTC, once for a page', async () => {
    await openPage(media(A, { target: { kind: 'adaptive' }, hubFeatures: [] }))
    const questions = (): number => said.filter((m) => m.type === 'ticketRequest').length
    expect(questions()).toBe(1)
    act(() => hubSaysOnThePage(['auto']))
    await settle()
    // The view stays where it is until the camera is opened again.
    expect(isMedia()).toBe(false)
    expect(said.filter((m) => m.type === 'hubWord')).toEqual([{ type: 'hubWord', features: ['auto'] }])
    host.takeCamera({ request: 'r1', config: media(B, { target: { kind: 'adaptive' }, hubFeatures: [] }) })
    await settle()
    expect(transports().at(-1)).toEqual([B, 'media', null])
    expect(questions()).toBe(1)
  })

  it('a view that chooses automatic later stays, unless the hub is known not to have it', async () => {
    await openPage(media(A, { hubFeatures: ['auto'] }))
    const setQuality = vi.fn()
    act(() => player().onSession({ opening: OPENING, shownCodec: null, setQuality }))
    act(() => controls().setTarget({ kind: 'adaptive' }))
    await settle()
    expect(isMedia()).toBe(true)
    expect(setQuality).toHaveBeenCalledWith('auto')
    expect(player().quality).toBe('auto')
    host.takeCamera({ request: 'r1', config: media(B, { serverUrl: 'https://old.test', hubFeatures: [] }) })
    await settle()
    expect(isMedia()).toBe(true)
    act(() => controls().setTarget({ kind: 'adaptive' }))
    await settle()
    expect(transports().at(-1)).toEqual([B, 'webrtc', 'automatic-quality'])
  })

  it('tells the host why the picture is smaller, and when that is over', async () => {
    await openPage(media())
    shows()
    const notes = (): unknown[] => said.filter((m) => m.type === 'liveNotes').map(({ deviceId, quality }) => [deviceId, quality])
    act(() => player().onServed({ served: 'low', reduced: 'link-slow' }))
    expect(notes().at(-1)).toEqual([A, 'link-slow'])
    act(() => player().onServed({ served: 'mid', reduced: null }))
    expect(notes().at(-1)).toEqual([A, null])
    act(() => player().onServed({ served: 'low', reduced: 'detection-busy' }))
    act(() => controls().setMic(true))
    await settle()
    expect(notes().at(-1)).toEqual([A, null])
  })

  const REPORT = { askedMs: 0, heardAfterMs: null, offsetMs: null, restarts: 0 }
  const sounds = (state: string, reason: string | null = null, more: object = {}): void =>
    act(() => player().onSound?.({ state, reason, isThere: null, report: { ...REPORT, ...more } }))
  const soundNotes = (): unknown[] => said.filter((m) => m.type === 'liveNotes').map((m) => m.sound)
  const soundLines = (): unknown[] =>
    said.filter((m) => m.type === 'log' && m.scope === 'live-audio' && m.msg === 'sound after unmute').map((m) => m.data)

  it('has the camera’s sound itself, in the touch that asks for it, and again when it is asked for again', async () => {
    await openPage(media())
    shows()
    expect(player().isMuted).toBe(true)
    videoElement().muted = false
    act(() => controls().setMuted(false))
    expect(player().isMuted).toBe(false)
    expect(mutes).toEqual([false])
    // The app writes on the element too. The picture itself has no sound, and a browser may hold one that says it has.
    expect(videoElement().muted).toBe(true)
    sounds('blocked')
    expect(soundNotes().at(-1)).toBe('sound-blocked')
    act(() => controls().setMuted(false))
    expect(mutes).toEqual([false, false])
    sounds('heard')
    expect(soundNotes().at(-1)).toBeNull()
    act(() => controls().setMuted(true))
    expect(player().isMuted).toBe(true)
    await settle(5_000)
    expect(isMedia()).toBe(true)
    expect(transports()).toEqual([[A, 'media', null]])
  })

  it('opens with its sound on', async () => {
    await openPage(media(A, { muted: false }))
    expect(player().isMuted).toBe(false)
    expect(FakePeer.all).toEqual([])
  })

  it('says that the hub has no sound to send, and stays', async () => {
    await openPage(media(A, { muted: false, hubFeatures: ['auto'] }))
    shows()
    sounds('silent', 'no-track')
    expect(soundNotes().at(-1)).toBe('sound-not-offered')
    act(() => player().onServed({ served: 'low', reduced: 'link-slow' }))
    expect(said.filter((m) => m.type === 'liveNotes').at(-1)).toMatchObject({ quality: 'link-slow', sound: 'sound-not-offered' })
    await settle(5_000)
    expect(isMedia()).toBe(true)
    act(() => controls().setMic(true))
    await settle()
    expect(said.filter((m) => m.type === 'liveNotes').at(-1)).toMatchObject({ quality: null, sound: null })
  })

  it('reports the sound after an unmute with what the player knows of it, and once more when it ends', async () => {
    await openPage(media())
    shows()
    act(() => controls().setMuted(false))
    sounds('waiting')
    sounds('heard', null, { heardAfterMs: 310 })
    expect(soundLines()).toEqual([])
    await settle(2_100)
    expect(soundLines()).toEqual([{ deviceId: A, verdict: 'heard', reason: null, isThere: null, ...REPORT, heardAfterMs: 310 }])
    act(() => controls().setMuted(true))
    sounds('muted', null, { heardAfterMs: 310, offsetMs: 12, restarts: 1 })
    await settle(5_000)
    expect(soundLines()).toHaveLength(2)
    expect(soundLines().at(-1)).toMatchObject({ verdict: 'muted', offsetMs: 12, restarts: 1 })
  })

  it('a browser that has no media source is on WebRTC from the start', async () => {
    vi.stubGlobal('MediaSource', undefined)
    await openPage(media())
    await playing()
    expect(videos()).toBe(1)
    expect(transports()).toEqual([[A, 'webrtc', 'no-media-source']])
  })

  it('opens on the media connection at an http address when the host opens data channels', async () => {
    await openPage(media(A, { serverUrl: 'http://hub.test', mediaChannel: true }))
    await settle()
    expect(isMedia()).toBe(true)
    expect(transports()).toEqual([[A, 'media', null]])
  })

  it.each(['address', 'busy', 'NOT_FOUND', 'failed'])('stays here, and tries again, when the hub refuses the data channel: %s', async (refused) => {
    held.isReal = true
    await openPage(media(A, { serverUrl: 'http://hub.test', mediaChannel: true }))
    const answered = new Set<unknown>()
    const answers = (): void => {
      for (const asked of said.filter(({ requestId }) => requestId !== undefined && !answered.has(requestId))) {
        answered.add(asked.requestId)
        act(() => {
          if (asked.type === 'ticketRequest') window.__dominevoEmbedPage?.ticketAnswer({ requestId: asked.requestId, ticket: 't' })
          if (asked.type === 'channelRequest') window.__dominevoEmbedPage?.channelAnswer({ requestId: asked.requestId, refused })
        })
      }
    }
    for (let n = 0; n < 40; n += 1) {
      answers()
      await settle(250)
    }
    expect(said.filter((m) => m.type === 'channelRequest').length).toBeGreaterThan(2)
    expect(transports()).toEqual([[A, 'media', null]])
    expect(said.filter((m) => m.step === 'trouble').map((m) => m.failure)).toContain('no-connection')
    expect(FakePeer.all.every((peer) => peer.closed)).toBe(true)
  })

  it.each(['NOT_FOUND', 'restarting', 'switched-off'])('stays here when the hub gives no ticket: %s', async (refused) => {
    held.isReal = true
    await openPage(media())
    await settle()
    for (const asked of said.filter((m) => m.type === 'ticketRequest')) {
      act(() => window.__dominevoEmbedPage?.ticketAnswer({ requestId: asked.requestId, refused }))
    }
    await settle(10_000)
    expect(FakePeer.all).toEqual([])
    expect(transports()).toEqual([[A, 'media', null]])
  })

  it('a camera of a person’s choice may be woken; a page the host loaded again by itself may not wake it', async () => {
    await openPage(media())
    expect(player().isAsked).toBe(true)
    host.takeCamera({ request: 'r1', config: media(B, { unasked: true }) })
    await settle()
    expect(player()).toMatchObject({ camera: B, isAsked: false })
    act(() => controls().reconnect())
    expect(player().isAsked).toBe(true)
    act(() => controls().reconnect(true))
    expect(player().isAsked).toBe(false)
    act(() => window.__dominevoEmbedPage?.setDevice({ deviceId: A }))
    await settle()
    expect(player()).toMatchObject({ camera: A, isAsked: true })
  })

  it('a person without the right keeps no snapshot, on whichever player the page goes to', async () => {
    const OLD = 'https://hub.example/old.jpg'
    const isDrawn = (): boolean => [...document.querySelectorAll('img')].some(({ src }) => src === OLD)
    await openPage(media(A, { snapshot: OLD }))
    expect(player().posterUrl).toBe(OLD)
    act(() => player().onState({ state: 'error', reason: 'not-found', isFinal: false }))
    expect(player().posterUrl).toBeUndefined()
    // Asked again, and pushed again by the host: still no picture came.
    act(() => player().onState({ state: 'connecting', waitingFor: null }))
    act(() => controls().setSnapshot(OLD))
    expect(player().posterUrl).toBeUndefined()
    act(() => controls().setMic(true))
    await settle()
    expect(isMedia()).toBe(false)
    expect(isDrawn()).toBe(false)
  })

  it('a picture that comes after a denial brings the snapshot of the host back', async () => {
    const NEW = 'https://hub.example/new.jpg'
    await openPage(media())
    act(() => player().onState({ state: 'error', reason: 'scope', isFinal: true }))
    shows()
    act(() => controls().setSnapshot(NEW))
    expect(player().posterUrl).toBe(NEW)
  })

  it('a swap says for itself which player the new camera opens on', async () => {
    await openPage(media())
    shows()
    act(() => window.__dominevoEmbedPage?.setDevice({ deviceId: B, media: false }))
    await playing()
    expect(isMedia()).toBe(false)
    act(() => window.__dominevoEmbedPage?.setDevice({ deviceId: A, media: true }))
    await settle()
    expect(isMedia()).toBe(true)
  })

  it('a failure stays here, is told to the host, and every attempt is in the log', async () => {
    await openPage(media())
    shows()
    const states = (): unknown[] =>
      said.filter((m) => m.type === 'state').map(({ state, message, retry, isLong }) => ({ state, message, retry, isLong }))
    const before = states().length
    act(() => {
      player().onTrouble({ reason: 'frozen', detail: null, failures: 1, againInMs: 0 })
      player().onState({ state: 'connecting', waitingFor: null })
      player().onTrouble({ reason: 'no-connection', detail: '1006', failures: 2, againInMs: 900 })
      player().onState({ state: 'trying-again', reason: 'no-connection', isLong: false })
      player().onState({ state: 'trying-again', reason: 'no-connection', isLong: true })
    })
    await settle(60_000)
    expect(states().slice(before)).toEqual([
      { state: 'connecting', retry: 'page' },
      { state: 'error', message: 'no-connection', retry: 'page' },
      { state: 'error', message: 'no-connection', retry: 'page', isLong: true },
    ])
    expect(isMedia()).toBe(true)
    expect(FakePeer.all).toEqual([])
    expect(transports()).toEqual([[A, 'media', null]])
    act(() => {
      player().onState({ state: 'playing' })
      player().onState({ state: 'playing' })
    })
    expect(transportLogs()).toEqual([
      expect.objectContaining({ data: { deviceId: A, reason: 'frozen', detail: null, failures: 1, againInMs: 0 } }),
      expect.objectContaining({
        data: { deviceId: A, reason: 'no-connection', detail: '1006', failures: 2, againInMs: 900 },
      }),
      expect.objectContaining({ msg: 'live picture is back', data: { deviceId: A, failures: 2 } }),
    ])
  })

  it('another quality of its own moves nothing', async () => {
    await openPage(media())
    shows()
    act(() => controls().setTarget({ kind: 'profile', profile: 'high' }))
    await settle()
    expect(isMedia()).toBe(true)
    expect(player().quality).toBe('high')
  })

  it('the same quality chosen again reaches the player, which may have been refused it', async () => {
    await openPage(media())
    const setQuality = vi.fn()
    act(() => player().onSession({ opening: OPENING, shownCodec: null, setQuality }))
    act(() => controls().setTarget({ kind: 'profile', profile: 'mid' }))
    expect(setQuality).toHaveBeenCalledWith('mid')
  })

  it('every state names the camera it is of', async () => {
    await openPage(media())
    shows()
    act(() => window.__dominevoEmbedPage?.setDevice({ deviceId: B }))
    await settle()
    shows()
    const states = said.filter((m) => m.type === 'state')
    expect(states.map((m) => m.deviceId).filter((id) => id !== A && id !== B)).toEqual([])
    expect(states.at(-1)?.deviceId).toBe(B)
  })

  it('the host’s "again" reaches the player that is on the screen', async () => {
    await openPage(media())
    shows()
    const before = player().reconnectSignal
    act(() => controls().reconnect())
    expect(player().reconnectSignal).toBe(before + 1)
    expect(isMedia()).toBe(true)
  })

  it('hands what was asked of the timeline to the control channel, the last word only', async () => {
    await openPage(media())
    shows()
    act(() => controls().playRecorded(A, 1_700_000_000_000, 'low'))
    act(() => controls().seek(1_700_000_060_000))
    const channel = await playing()
    const sent = channel.sent.join('\n')
    expect(sent).toContain('1700000060000')
    expect(sent).not.toContain('1700000000000')
  })

  it('back to live moves nothing: it is live', async () => {
    await openPage(media())
    shows()
    act(() => controls().goLive())
    expect(isMedia()).toBe(true)
  })

  it('a still asked for outside a drag moves nothing; a drag does', async () => {
    await openPage(media())
    shows()
    act(() => controls().scrubTo(1_700_000_000_000))
    await settle()
    expect(isMedia()).toBe(true)
    act(() => controls().scrubStart('d1'))
    act(() => controls().scrubTo(1_700_000_060_000))
    const channel = await playing()
    expect(isMedia()).toBe(false)
    expect(channel.sent.join('\n')).toContain('1700000060000')
  })

  it('a recording waits for the other player to have a picture, not for this one', async () => {
    await openPage(media())
    shows()
    act(() => controls().startLiveCapture())
    await settle()
    const errors = (): unknown[] => said.filter((m) => m.type === 'liveCaptureError')
    expect(errors()).toEqual([])
    await playing()
    await act(async () => videoElement().dispatchEvent(new Event('playing')))
    // jsdom cannot record, so the attempt itself is what can be seen.
    expect(errors()).toHaveLength(1)
  })

  it('gives the next camera a chance of its own', async () => {
    await openPage(media())
    shows()
    act(() => controls().setMic(true))
    await playing()
    act(() => controls().setMuted(true))
    host.takeCamera({ request: 'r1', config: media(B) })
    await settle()
    expect(isMedia()).toBe(true)
    expect(player().camera).toBe(B)
    expect(FakePeer.all.every((peer) => peer.closed)).toBe(true)
  })

  it('gives the camera back with nothing left in the picture', async () => {
    await openPage(media())
    shows()
    const video = videoElement()
    const emptied = vi.spyOn(video, 'load').mockImplementation(() => undefined)
    video.src = 'blob:picture'
    host.giveBackCamera('r1')
    await settle(5_000)
    expect(video.hasAttribute('src')).toBe(false)
    expect(emptied).toHaveBeenCalled()
    expect(videos()).toBe(0)
  })

  it('tells the hub log how the quality was chosen', async () => {
    await openPage(media())
    shows()
    act(() => player().onClimb({ atMs: 300, to: 'high', outcome: 'shown' }))
    expect(transportLogs()).toEqual([
      expect.objectContaining({ data: { deviceId: A, atMs: 300, to: 'high', outcome: 'shown' } }),
    ])
  })

  it('never says the token or a ticket', async () => {
    held.isReal = true
    await openPage(media())
    act(() => window.__dominevoEmbedPage?.ticketAnswer({ requestId: 'ticket-1', ticket: 'only-once' }))
    await settle(5_000)
    expect(JSON.stringify(said)).not.toMatch(new RegExp(`only-once|${TOKEN}`))
  })
})
