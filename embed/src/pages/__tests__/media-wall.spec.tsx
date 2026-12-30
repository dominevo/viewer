/**
 * planning#1368 — a wall on the hub's media connection, mounted: which player each tile has, on which connection, and
 * what it says when it has no picture. The WebRTC player is the real one; the media player and the connection are held
 * here. What they do by themselves is specified in the library.
 */
import { act, cleanup, render } from '@testing-library/react'
import { createElement, useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EmbedGridPage } from '../EmbedGridPage'
import { FakePeer, HUB, installBrowser, removeBrowser, said, settle, TOKEN } from './player-page-harness'

interface HeldPlayer {
  readonly link: { readonly at: number }
  readonly camera: number
  readonly quality: string
  readonly reconnectSignal: number
  readonly isAsked: boolean
  readonly posterUrl?: string
  readonly isMuted?: boolean
  readonly onSound?: (news: object) => void
  readonly onTimeline: (news: object) => void
  readonly onVideoElement: (video: HTMLVideoElement | null) => void
  readonly onSession: (session: object | null) => void
  readonly onState: (state: object) => void
  readonly onServed: (picture: object) => void
  readonly onTrouble: (trouble: object) => void
  readonly onHandOver: (reason: string, detail: string | null, report: object) => void
}
const held = vi.hoisted(() => ({
  players: new Map<number, HeldPlayer>(),
  mounts: [] as number[],
  streams: 4 as number | 'fails',
  links: [] as object[],
  closed: [] as number[],
  webrtcProps: new Set<string>(),
  hubSays: (_: readonly string[]): void => undefined,
}))

vi.mock('@dominevo/ui-library', async (original) => {
  const real = await original<typeof import('@dominevo/ui-library')>()
  return {
    ...real,
    CameraStreamPlayer: (props: Parameters<typeof real.CameraStreamPlayer>[0]) => {
      for (const name of Object.keys(props)) held.webrtcProps.add(name)
      return createElement(real.CameraStreamPlayer, props)
    },
  }
})

vi.mock('@dominevo/sdk', async (original) => {
  const { fakeSystem } = await import('./fake-hub')
  return { ...(await original<object>()), createSystem: fakeSystem }
})
vi.mock('@dominevo/ui-library/media-player', async (original) => ({
  ...(await original<object>()),
  HubLink: class {
    readonly at = held.links.length
    constructor(deps: { readonly onHubWord: (word: object) => void }) {
      held.links.push(this)
      held.hubSays = (features) => deps.onHubWord({ hubUrl: 'https://hub.test', features })
    }
    acquire = async (): Promise<object> =>
      held.streams === 'fails'
        ? { ok: false, kind: 'failed', failure: 'no-connection', detail: 'late', againInMs: 1 }
        : { ok: true, warm: true, connection: { isOpen: true, limits: { streams: held.streams } } }
    moveTo(): void {}
    hidden(): void {}
    visible(): void {}
    close(): void {
      held.closed.push(this.at)
    }
  },
  MediaLivePlayer: (props: HeldPlayer) => {
    held.players.set(props.camera, props)
    useEffect(() => {
      held.mounts.push(props.camera)
      return () => void held.players.delete(props.camera)
    }, [props.camera])
    return createElement('video', { ref: props.onVideoElement, 'data-media': props.camera })
  },
}))

const OPENING = {
  connectedMs: 40, warmConnection: false, carrier: 'websocket', openedMs: 60, firstPictureMs: 90, drawnMs: 120,
  codec: 'avc1.4d0033', codecPath: 'as-is', reduced: null, served: 'low', attach: 'current-gop',
  waitedFor: null, mediaSource: 'managed',
}
const WORDS = { 'link-slow': 'Smaller for now', busy: 'The hub is busy', 'sound-not-offered': 'No sound from this hub', 'recorded-not-offered': 'No recordings from this hub', 'battery-asleep': 'It is asleep', frozen: 'It stands still', 'insecure-address': 'Not at this address', 'no-media-source': 'Not in this browser', 'old-hub': 'Update the hub' }

const CONFIG = {
  serverUrl: HUB, token: TOKEN, layout: 'auto', quality: 'low', showName: true, showBadges: true, muted: true,
  paused: false,
}
const OFFER = { media: true, mediaChannel: true, mediaWords: WORDS }

async function openWall(devices: readonly number[], more: object = OFFER): Promise<void> {
  window.__DOMINEVO_GRID__ = { ...CONFIG, devices, ...more }
  render(createElement(EmbedGridPage))
  await settle()
}
const wall = (): NonNullable<typeof window.__dominevoGrid> => {
  if (window.__dominevoGrid === undefined) throw new Error('no wall')
  return window.__dominevoGrid
}
const tell = async (change: (api: NonNullable<typeof window.__dominevoGrid>) => void): Promise<void> => {
  act(() => change(wall()))
  await settle()
}
const player = (camera: number): HeldPlayer => {
  const found = held.players.get(camera)
  if (found === undefined) throw new Error(`tile ${camera} has no media player`)
  return found
}
const cameras = (): number[] => [...held.players.keys()].sort((a, b) => a - b)
const linkOf = (camera: number): number => player(camera).link.at
const tile = (camera: number): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-device-id="${camera}"]`)
  if (found === null) throw new Error(`no tile ${camera}`)
  return found
}
const note = (camera: number): string | null => tile(camera).querySelector('[role="status"]')?.textContent ?? null
const of = (type: string): Record<string, unknown>[] => said.filter((m) => m.type === type)
const transportLogs = (): Record<string, unknown>[] => said.filter((m) => m.type === 'log' && m.scope === 'transport')

/** What the sessions were told of the sound. */
let mutes: [number, boolean][] = []
/** What they were told of the timeline. */
let moves: unknown[][] = []
const timelineOf = (camera: number): object =>
  new Proxy({}, { get: (_, what) => (...values: unknown[]) => void moves.push([camera, what, ...values.filter((v) => v !== undefined)]) })

/** The media player as the library behaves. */
function shows(camera: number): void {
  const props = player(camera)
  act(() => {
    props.onSession({
      opening: OPENING,
      timeline: timelineOf(camera),
      setMuted: (isMuted: boolean) => void mutes.push([camera, isMuted]),
      handOver: (reason: string, detail: string | null) => props.onHandOver(reason, detail, OPENING),
    })
    props.onServed({ served: 'low' })
    props.onState({ state: 'playing' })
  })
}

beforeEach(() => {
  installBrowser()
  held.players.clear()
  held.mounts = []
  mutes = []
  moves = []
  held.links = []
  held.closed = []
  held.streams = 4
  held.webrtcProps.clear()
  vi.stubGlobal('MediaSource', class extends EventTarget { static isTypeSupported = (): boolean => true })
})
afterEach(() => {
  removeBrowser()
  delete window.__DOMINEVO_GRID__
})

/** What a tile gave the WebRTC player before there was another one. */
const PROPS_OF_ALWAYS = [
  'addIceCandidate', 'applyDownlinkProbe', 'autoPlay', 'className', 'closeSession', 'getIceCandidates',
  'getIceServers', 'getSessionDebug', 'getSessionState', 'handleOffer', 'muted', 'onClientNetworkSample',
  'onControlChannel', 'onPeerConnection', 'onStateChange', 'onVideoElement', 'posterUrl', 'probeAuthToken',
  'reconnectSignal', 'reoffer', 'serverUrl', 'showControls', 'streamKey',
]

describe('a wall that was not offered the media connection', () => {
  it('draws each tile with the WebRTC player, and has nothing of the other one', async () => {
    await openWall([1, 2, 3], {})
    await tell((api) => api.setAudioOn([2]))
    await tell((api) => api.setQuality('mid'))
    await tell((api) => api.seek(1_000))
    await tell((api) => api.goLive())
    await settle(5_000)
    expect([...held.webrtcProps].sort()).toEqual(PROPS_OF_ALWAYS)
    expect(held.players.size).toBe(0)
    expect(held.links).toEqual([])
    expect(document.querySelectorAll('video')).toHaveLength(3)
    expect(FakePeer.all.length).toBeGreaterThanOrEqual(3)
    expect(window.__dominevoEmbedPage).toBeUndefined()
    expect([1, 2, 3].map(note)).toEqual([null, null, null])
    for (const type of ['ticketRequest', 'channelRequest', 'liveOpen']) expect(of(type)).toEqual([])
    expect(transportLogs()).toEqual([])
  })
})

describe('a wall that was offered it', () => {
  it('draws every tile with the media player, small, unasked, and makes no peer connection', async () => {
    await openWall([1, 2, 3])
    expect(cameras()).toEqual([1, 2, 3])
    expect(cameras().map((id) => [player(id).quality, player(id).isAsked])).toEqual(Array(3).fill(['low', false]))
    expect(FakePeer.all).toEqual([])
  })

  it('uses a second connection above what the hub allows on one, and says so above its own share', async () => {
    await openWall(Array.from({ length: 9 }, (_, i) => i + 1))
    expect(cameras().map(linkOf)).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2])
    cleanup()
    held.streams = 1
    await openWall([21, 22, 23, 24, 25])
    expect(note(24)).toBeNull()
    expect(note(25)).toBe('The hub is busy')
  })

  it('leaves the streams alone when the wall is dragged, resized, or gets another camera', async () => {
    await openWall([1, 2, 3])
    ;[1, 2, 3].forEach(shows)
    await tell((api) => api.setLayout(1))
    await tell((api) => api.setSpanEdit(true))
    await tell((api) => api.setDevices([3, 1, 2]))
    await tell((api) => api.setDevices([3, 1, 2, 4]))
    await tell((api) => api.setQuality('mid'))
    expect(held.mounts.filter((id) => id !== 4).sort()).toEqual([1, 2, 3])
    expect(player(1).quality).toBe('mid')
  })

  it('lets go of the stream of a paused tile, and gives its place away', async () => {
    held.streams = 1
    await openWall([1, 2, 3, 4, 5])
    expect(note(5)).toBe('The hub is busy')
    await tell((api) => api.setPaused([2]))
    expect(cameras()).toEqual([1, 3, 4, 5])
    expect(note(5)).toBeNull()
  })

  const sounds = (camera: number, state: string, reason: string | null = null): void =>
    act(() =>
      player(camera).onSound?.({
        state, reason, isThere: null, report: { askedMs: 0, heardAfterMs: null, offsetMs: null, restarts: 0 },
      }),
    )
  const speaker = (camera: number, label: string): HTMLElement => {
    const found = tile(camera).querySelector<HTMLElement>(`[aria-label="${label}"]`)
    if (found === null) throw new Error(`tile ${camera} has no "${label}"`)
    return found
  }

  it('gives a tile its sound where it is, and leaves the others', async () => {
    await openWall([1, 2])
    ;[1, 2].forEach(shows)
    await tell((api) => api.setAudioOn([2]))
    expect([player(1).isMuted, player(2).isMuted]).toEqual([true, false])
    await tell((api) => api.setAudioOn([]))
    expect(player(2).isMuted).toBe(true)
    expect(FakePeer.all).toEqual([])
    expect(transportLogs()).toEqual([])
  })

  it('starts the sound in the touch itself; while the browser holds it, the speaker is off and a press tries again', async () => {
    await openWall([1])
    shows(1)
    act(() => speaker(1, 'Listen').click())
    expect(mutes).toEqual([[1, false]])
    expect(of('audioToggle')).toHaveLength(1)
    await tell((api) => api.setAudioOn([1]))
    sounds(1, 'blocked')
    act(() => speaker(1, 'Listen').click())
    expect(mutes).toEqual([[1, false], [1, false]])
    // The host has it on already.
    expect(of('audioToggle')).toHaveLength(1)
    sounds(1, 'heard')
    act(() => speaker(1, 'Mute').click())
    expect(mutes.at(-1)).toEqual([1, true])
    expect(of('audioToggle')).toHaveLength(2)
  })

  it('says on the tile why nothing is heard, and reports it', async () => {
    await openWall([1, 2], { ...OFFER, hubFeatures: ['auto'] })
    ;[1, 2].forEach(shows)
    await tell((api) => api.setAudioOn([2]))
    sounds(2, 'silent', 'no-track')
    expect([note(1), note(2)]).toEqual([null, 'No sound from this hub'])
    await settle(2_100)
    expect(said.filter((m) => m.type === 'log' && m.scope === 'live-audio').map((m) => m.data)).toEqual([
      expect.objectContaining({ deviceId: 2, verdict: 'silent', reason: 'no-track' }),
    ])
    sounds(2, 'muted')
    expect(note(2)).toBeNull()
    expect(cameras()).toEqual([1, 2])
  })

  it('keeps a tile that is made large, with automatic quality, and says when it is smaller for a slow link', async () => {
    await openWall([1, 2], { ...OFFER, quality: 'auto' })
    ;[1, 2].forEach(shows)
    await tell((api) => api.setSpans({ 2: { cw: 2, ch: 1 } }))
    expect(cameras().map((id) => player(id).quality)).toEqual(['low', 'auto'])
    expect(FakePeer.all).toEqual([])
    act(() => player(2).onServed({ served: 'low', reduced: 'link-slow' }))
    expect([note(1), note(2)]).toEqual([null, 'Smaller for now'])
    act(() => player(2).onServed({ served: 'mid', reduced: null }))
    expect(note(2)).toBeNull()
  })

  it('keeps a tile that is made large on a hub without automatic quality', async () => {
    await openWall([1, 2], { ...OFFER, quality: 'auto', hubFeatures: [] })
    ;[1, 2].forEach(shows)
    await tell((api) => api.setSpans({ 2: { cw: 2, ch: 1 } }))
    act(() => held.hubSays([]))
    await settle()
    expect(cameras().map((id) => player(id).quality)).toEqual(['low', 'auto'])
    expect(held.mounts).toEqual([1, 2])
    expect(FakePeer.all).toEqual([])
  })

  it('says on each tile why this device or address can have no picture', async () => {
    await openWall([1, 2], { ...OFFER, serverUrl: 'http://hub.test', mediaChannel: false })
    expect(cameras()).toEqual([])
    expect([note(1), note(2)]).toEqual(Array(2).fill('Not at this address'))
    expect(transportLogs().map((m) => m.data)).toContainEqual({ deviceId: 2, reason: 'insecure-address', detail: null })
    cleanup()
    vi.stubGlobal('MediaSource', undefined)
    await openWall([3])
    await settle(60_000)
    expect(note(3)).toBe('Not in this browser')
    expect(FakePeer.all).toEqual([])
  })

  it('a tile whose player gives up says why, leaves the others alone, and comes back when it is asked for again', async () => {
    await openWall([1, 2])
    ;[1, 2].forEach(shows)
    act(() => player(2).onHandOver('command', 'command-unsupported', OPENING))
    await settle()
    expect(cameras()).toEqual([1])
    expect([note(1), note(2)]).toEqual([null, 'Update the hub'])
    await tell((api) => api.reconnect())
    expect(cameras()).toEqual([1, 2])
    expect(note(2)).toBeNull()
    expect(FakePeer.all).toEqual([])
  })

  it('moves its tiles along the timeline together, each on its own connection, with no peer connection', async () => {
    await openWall([1, 2])
    ;[1, 2].forEach(shows)
    await tell((api) => api.scrubStart())
    await tell((api) => api.scrubTo(5_000))
    await tell((api) => api.scrubCommit(6_000))
    await tell((api) => api.setRate(0))
    await tell((api) => api.seek(7_000))
    await tell((api) => api.goLive())
    const of1 = moves.filter(([camera]) => camera === 1).map(([, ...move]) => move)
    expect(of1.filter(([what]) => what !== 'setRate')).toEqual([
      ['scrubStart'],
      ['scrubTo', 5_000],
      ['scrubCommit', 6_000],
      ['pause'],
      ['seek', 7_000],
      ['pause'],
      ['goLive'],
    ])
    expect(moves.filter(([camera]) => camera === 2).map(([, ...move]) => move)).toEqual(of1)
    expect(cameras()).toEqual([1, 2])
    expect(FakePeer.all).toEqual([])
  })

  it('says on the tile why its recording is not shown, until it is live again', async () => {
    await openWall([1, 2])
    ;[1, 2].forEach(shows)
    await tell((api) => api.seek(5_000))
    act(() => player(2).onTimeline({ kind: 'refused', command: 'seek', reason: 'command-unsupported' }))
    expect([note(1), note(2)]).toEqual([null, 'No recordings from this hub'])
    expect(said.filter((m) => m.scope === 'recorded:session').map((m) => m.data)).toEqual([
      expect.objectContaining({ deviceId: 2, what: 'seek', reason: 'command-unsupported' }),
    ])
    await tell((api) => api.goLive())
    expect(note(2)).toBeNull()
    expect(FakePeer.all).toEqual([])
  })

  it('wakes a sleeping camera only for the person who pressed play on its tile, and once', async () => {
    await openWall([1, 2], { ...OFFER, pausedIds: [1, 2] })
    expect(cameras()).toEqual([])
    await act(async () => tile(1).querySelector<HTMLElement>('[aria-label="Play"]')?.click())
    expect(of('pauseToggle')).toHaveLength(1)
    await tell((api) => api.setPaused([]))
    expect([player(1).isAsked, player(2).isAsked]).toEqual([true, false])
    // The app comes back: nobody asked for that.
    await tell((api) => api.reconnect())
    expect([player(1).isAsked, player(1).reconnectSignal]).toEqual([false, 1])
  })

  it('says why a tile has no picture, in the words of the host, and stops when it has one', async () => {
    await openWall([1, 2])
    shows(1)
    act(() => player(2).onState({ state: 'error', reason: 'battery-asleep', isFinal: false }))
    act(() => player(1).onState({ state: 'trying-again', reason: 'frozen', isLong: false }))
    expect([note(1), note(2)]).toEqual(['It stands still', 'It is asleep'])
    act(() => player(1).onState({ state: 'playing' }))
    expect(note(1)).toBeNull()
  })

  it('calls it a full hub when only the further connections are refused', async () => {
    await openWall([1, 2, 3, 4, 5])
    shows(1)
    const refused = { state: 'trying-again', reason: 'no-connection', isLong: false }
    act(() => player(5).onState(refused))
    act(() => player(1).onState(refused))
    expect([note(1), note(5)]).toEqual(['no-connection', 'The hub is busy'])
  })

  it('tells how each tile opened, and nothing secret', async () => {
    await openWall([1, 2])
    shows(1)
    act(() => player(2).onTrouble({ reason: 'busy', detail: null, failures: 1, againInMs: 10_000 }))
    const steps = of('liveOpen').map((m) => [m.deviceId, m.step])
    expect(steps).toContainEqual([1, 'ready'])
    expect(steps).toContainEqual([1, 'connected'])
    expect(steps).toContainEqual([2, 'trouble'])
    expect(JSON.stringify(said)).not.toContain(TOKEN)
  })

  it('lets go of every connection with the page', async () => {
    held.streams = 1
    await openWall([1, 2])
    removeBrowser()
    expect([...held.closed].sort()).toEqual([0, 1])
    expect(window.__dominevoEmbedPage).toBeUndefined()
  })
})
