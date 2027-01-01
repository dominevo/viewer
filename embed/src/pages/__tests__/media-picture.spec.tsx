/**
 * planning#1368 — which player draws a camera, mounted: the one the host names, the hub's media connection or the WebRTC
 * player, never both and never the other one. The WebRTC player is the real one; the media player is held here, so a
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
  said.filter((m) => m.step === 'transport').map((m) => [m.deviceId, m.transport])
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
    expect(transports()).toEqual([[A, 'media']])
    // The host forgets what it heard before `ready`.
    expect(said.filter((m) => m.type === 'liveOpen').map((m) => m.step)).toEqual(['ready', 'transport', 'connected'])
  })

  const states = (): unknown[] =>
    said.filter((m) => m.type === 'state').map(({ state, message, retry, isLong }) => ({ state, message, retry, isLong }))
  const ENDED = { state: 'error', retry: 'never', isLong: true }

  it('at an http address whose host opens no channel it says why there is no picture', async () => {
    await openPage(media(A, { serverUrl: 'http://hub.test' }))
    await settle(60_000)
    expect(videos()).toBe(0)
    expect(FakePeer.all).toEqual([])
    expect(transports()).toEqual([[A, 'media']])
    expect(states().at(-1)).toEqual({ ...ENDED, message: 'insecure-address' })
    expect(said.filter((m) => m.step === 'trouble').map((m) => m.failure)).toEqual(['insecure-address'])
  })

  it('in a browser without a media source it says so, keeps the snapshot, and looks again when a person asks', async () => {
    const source = globalThis.MediaSource
    vi.stubGlobal('MediaSource', undefined)
    await openPage(media(A, { snapshot: 'https://hub.example/last.jpg' }))
    await settle(60_000)
    expect(states().at(-1)).toEqual({ ...ENDED, message: 'no-media-source' })
    expect(document.querySelector('img')?.src).toBe('https://hub.example/last.jpg')
    const before = states().length
    act(() => controls().reconnect())
    // It is an answer to the press, so it is said again.
    expect(states().slice(before)).toEqual([{ ...ENDED, message: 'no-media-source' }])
    expect(FakePeer.all).toEqual([])
    vi.stubGlobal('MediaSource', source)
  })

  it.each(['command', 'picture-in-picture', 'sound'])('a player that gives up ends the view with its reason: %s', async (reason) => {
    await openPage(media())
    shows()
    act(() => player().onServed({ served: 'low', reduced: 'link-slow' }))
    act(() => player().onHandOver(reason, 'command-unsupported', OPENING))
    await settle(60_000)
    expect(held.props).toBeNull()
    expect(FakePeer.all).toEqual([])
    expect(states().at(-1)).toEqual({ ...ENDED, message: 'old-hub' })
    expect(said.filter((m) => m.type === 'liveNotes').at(-1)).toMatchObject({ quality: null })
    expect(transportLogs()).toEqual([
      expect.objectContaining({ data: { deviceId: A, reason: 'old-hub', detail: 'command-unsupported' } }),
    ])
    // The hub may have been updated since.
    act(() => controls().reconnect())
    await settle()
    shows()
    expect(isMedia()).toBe(true)
    expect(states().at(-1)).toMatchObject({ state: 'playing' })
  })

  it('a hub that is too old for it is said to be, and is asked again', async () => {
    held.isReal = true
    await openPage(media())
    const answered = new Set<unknown>()
    for (let n = 0; n < 40; n += 1) {
      for (const { requestId } of said.filter((m) => m.type === 'ticketRequest' && !answered.has(m.requestId))) {
        answered.add(requestId)
        act(() => window.__dominevoEmbedPage?.ticketAnswer({ requestId, refused: 'old-hub' }))
      }
      await settle(250)
    }
    expect(answered.size).toBeGreaterThan(2)
    expect(states().at(-1)).toEqual({ state: 'error', message: 'old-hub', retry: 'page', isLong: true })
    expect(FakePeer.all).toEqual([])
  })

  it('plays automatic quality on a hub that decides it, and on one that has said nothing yet', async () => {
    const AUTO = { target: { kind: 'adaptive' } }
    await openPage(media(A, { ...AUTO, hubFeatures: ['auto'] }))
    expect(player()).toMatchObject({ camera: A, quality: 'auto' })
    host.takeCamera({ request: 'r1', config: media(B, { ...AUTO, serverUrl: 'https://other.test' }) })
    await settle()
    expect(player()).toMatchObject({ camera: B, quality: 'auto' })
    expect(FakePeer.all).toEqual([])
    expect(transports()).toEqual([[A, 'media'], [B, 'media']])
  })

  it('asks an older hub for automatic quality all the same: the player takes a fixed one there', async () => {
    await openPage(media(A, { target: { kind: 'adaptive' }, hubFeatures: [] }))
    expect(player()).toMatchObject({ camera: A, quality: 'auto' })
    act(() => hubSaysOnThePage([]))
    await settle(5_000)
    expect(isMedia()).toBe(true)
    expect(FakePeer.all).toEqual([])
    expect(said.filter((m) => m.type === 'hubWord')).toEqual([{ type: 'hubWord', features: [] }])
  })

  it('a view that chooses automatic later stays', async () => {
    await openPage(media(A, { hubFeatures: [] }))
    const setQuality = vi.fn()
    act(() => player().onSession({ opening: OPENING, shownCodec: null, setQuality }))
    act(() => controls().setTarget({ kind: 'adaptive' }))
    await settle()
    expect(isMedia()).toBe(true)
    expect(setQuality).toHaveBeenCalledWith('auto')
    expect(player().quality).toBe('auto')
  })

  it('tells the host why the picture is smaller, and when that is over', async () => {
    await openPage(media())
    shows()
    const notes = (): unknown[] => said.filter((m) => m.type === 'liveNotes').map(({ deviceId, quality }) => [deviceId, quality])
    act(() => player().onServed({ served: 'low', reduced: 'link-slow' }))
    expect(notes().at(-1)).toEqual([A, 'link-slow'])
    act(() => player().onServed({ served: 'mid', reduced: null }))
    expect(notes().at(-1)).toEqual([A, null])
  })

  const REPORT = { askedMs: 0, heardAfterMs: null, offsetMs: null, restarts: 0 }
  const sounds = (state: string, reason: string | null = null, more: object = {}): void =>
    act(() => player().onSound?.({ state, reason, isThere: null, report: { ...REPORT, ...more } }))
  const soundNotes = (): unknown[] => said.filter((m) => m.type === 'liveNotes').map((m) => m.sound)
  const soundLines = (): unknown[] =>
    said.filter((m) => m.type === 'log' && m.scope === 'sound' && m.msg === 'sound after unmute').map((m) => m.data)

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
    expect(transports()).toEqual([[A, 'media']])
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
  })

  it('reports the sound after an unmute with what the player knows of it, and once more when it ends', async () => {
    await openPage(media())
    shows()
    act(() => controls().setMuted(false))
    sounds('waiting')
    sounds('heard', null, { heardAfterMs: 310 })
    expect(soundLines()).toEqual([])
    await settle(2_100)
    expect(soundLines()).toEqual([{ deviceId: A, tags: { deviceId: A }, verdict: 'heard', reason: null, isThere: null, ...REPORT, heardAfterMs: 310 }])
    act(() => controls().setMuted(true))
    sounds('muted', null, { heardAfterMs: 310, offsetMs: 12, restarts: 1 })
    await settle(5_000)
    expect(soundLines()).toHaveLength(2)
    expect(soundLines().at(-1)).toMatchObject({ verdict: 'muted', offsetMs: 12, restarts: 1 })
  })

  it('opens on the media connection at an http address when the host opens data channels', async () => {
    await openPage(media(A, { serverUrl: 'http://hub.test', mediaChannel: true }))
    await settle()
    expect(isMedia()).toBe(true)
    expect(transports()).toEqual([[A, 'media']])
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
    expect(transports()).toEqual([[A, 'media']])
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
    expect(transports()).toEqual([[A, 'media']])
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

  it('a person without the right keeps no snapshot, whatever becomes of the view', async () => {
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
    act(() => player().onHandOver('command', 'command-unsupported', OPENING))
    await settle()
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
    expect(transports()).toEqual([[A, 'media']])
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

  it('gives the next camera a chance of its own', async () => {
    await openPage(media())
    shows()
    act(() => player().onHandOver('command', null, OPENING))
    host.takeCamera({ request: 'r1', config: media(B) })
    await settle()
    expect(isMedia()).toBe(true)
    expect(player().camera).toBe(B)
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
