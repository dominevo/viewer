/**
 * planning#1368: the talk button of the player page and of the wall, mounted. A view on the hub's media connection talks
 * there, and nothing of WebRTC is opened for it; a view on WebRTC talks as it always did. The media player is held here:
 * what a talk does by itself is specified in the library.
 */
import type { AskForTalkSession, TalkNews } from '@dominevo/ui-library/media-player'
import { act, render } from '@testing-library/react'
import { createElement, useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EmbedGridPage } from '../EmbedGridPage'
import { answers, hubs } from './fake-hub'
import {
  config, FakePeer, FakeStream, FakeTrack, HUB, installBrowser, openPage, playing, removeBrowser, said, settle, TOKEN,
} from './player-page-harness'

interface HeldPlayer {
  readonly camera: number
  readonly quality: string
  readonly talk?: { readonly askForSession: AskForTalkSession }
  readonly onTalk?: (news: TalkNews) => void
  readonly onVideoElement: (video: HTMLVideoElement | null) => void
  readonly onSession: (session: object | null) => void
  readonly onState: (state: object) => void
  readonly onHandOver: (reason: string, detail: string | null, report: object) => void
}
const held = vi.hoisted(() => ({ players: new Map<number, HeldPlayer>(), voice: [] as [string, number][] }))

vi.mock('@dominevo/sdk', async (original) => {
  const { fakeSystem } = await import('./fake-hub')
  return { ...(await original<object>()), createSystem: fakeSystem }
})
vi.mock('@dominevo/ui-library/media-player', async (original) => ({
  ...(await original<object>()),
  HubLink: class {
    acquire = async (): Promise<object> => ({ ok: true, warm: true, connection: { isOpen: true, limits: { streams: 4 } } })
    moveTo(): void {}
    hidden(): void {}
    visible(): void {}
    close(): void {}
  },
  MediaLivePlayer: (props: HeldPlayer) => {
    held.players.set(props.camera, props)
    useEffect(() => () => void held.players.delete(props.camera), [props.camera])
    return createElement('video', { ref: props.onVideoElement, 'data-media': props.camera })
  },
}))

const A = 7
const B = 8
const REPORT = { camera: A, startedAfterMs: 90, sent: 25, dropped: 0, detail: 'words of the hub' }
const OPENING = { drawnMs: 120 }

const player = (camera: number): HeldPlayer => {
  const found = held.players.get(camera)
  if (found === undefined) throw new Error(`camera ${String(camera)} has no media player`)
  return found
}
const hears = (camera: number, news: TalkNews): void => act(() => player(camera).onTalk?.(news))

/** The media player as the library behaves: it answers a press in the press. */
function shows(camera: number): void {
  let isOn = false
  act(() => {
    player(camera).onSession({
      opening: OPENING,
      timeline: new Proxy({}, { get: () => () => undefined }),
      setMuted: () => undefined,
      setQuality: () => undefined,
      handOver: (reason: string, detail: string | null) => player(camera).onHandOver(reason, detail, OPENING),
      talk: {
        start: () => {
          held.voice.push(['start', camera])
          isOn = true
          player(camera).onTalk?.({ state: 'starting', obstacle: null })
        },
        stop: () => {
          held.voice.push(['stop', camera])
          if (!isOn) return
          isOn = false
          player(camera).onTalk?.({ state: 'ended', reason: 'released', report: REPORT, obstacle: null })
        },
      },
    })
    player(camera).onState({ state: 'playing' })
  })
}

const mic = vi.fn(async () => new FakeStream([new FakeTrack('audio')]))
const micStates = (): unknown[] =>
  said.filter((m) => m.type === 'micState').map(({ state, reason }) => (reason === undefined ? state : [state, reason]))
const talkLines = (): unknown[] => said.filter((m) => m.type === 'log' && m.scope === 'talk').map(({ msg, data }) => [msg, data])
/** What a talk over WebRTC would have opened. */
const isWebrtcUntouched = (): void => {
  expect(FakePeer.all).toEqual([])
  expect(mic).not.toHaveBeenCalled()
  expect(hubs.flatMap((hub) => hub.calls).filter(({ path }) => path.startsWith('intercom.'))).toEqual([])
}

beforeEach(() => {
  installBrowser()
  held.players.clear()
  held.voice = []
  mic.mockClear()
  vi.stubGlobal('MediaSource', class extends EventTarget { static isTypeSupported = (): boolean => true })
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: mic } })
  // jsdom counts no frames.
  Object.defineProperty(HTMLVideoElement.prototype, 'getVideoPlaybackQuality', {
    configurable: true,
    value: () => ({ totalVideoFrames: 0, droppedVideoFrames: 0 }),
  })
  answers.set('intercom.startSession', () => ({ sessionId: 'talk', sdpOffer: 'v=0' }))
})
afterEach(() => {
  removeBrowser()
  Reflect.deleteProperty(navigator, 'mediaDevices')
  Reflect.deleteProperty(HTMLVideoElement.prototype, 'getVideoPlaybackQuality')
  delete window.__DOMINEVO_GRID__
})

describe('the page of one camera', () => {
  const setMic = (on: boolean): void => act(() => window.__dominevoEmbed?.setMic(on))
  const opens = async (): Promise<void> => {
    await openPage(config(A, { media: true, target: { kind: 'profile', profile: 'mid' } }))
    shows(A)
  }

  it('talks over the media connection, with the same states, and stays on it', async () => {
    await opens()
    setMic(true)
    expect(held.voice).toEqual([['start', A]])
    hears(A, { state: 'talking', obstacle: null })
    setMic(false)
    expect(held.voice.at(-1)).toEqual(['stop', A])
    await settle(5_000)
    expect(micStates()).toEqual(['idle', 'starting', 'talking', 'idle'])
    expect(held.players.has(A)).toBe(true)
    isWebrtcUntouched()
  })

  it('tells the host why it came to nothing, as a word it has a sentence for, and does not change to WebRTC', async () => {
    await opens()
    setMic(true)
    hears(A, { state: 'refused', reason: 'not-possible', retryAfterS: null, report: REPORT, obstacle: 'hub' })
    expect(micStates().at(-1)).toEqual(['error', 'talk-not-offered'])
    expect(talkLines()).toEqual([
      ['talk refused', expect.objectContaining({ deviceId: A, reason: 'not-possible', obstacle: 'hub', detail: 'words of the hub' })],
    ])
    await settle(6_000)
    expect(micStates().at(-1)).toBe('idle')
    expect(held.players.has(A)).toBe(true)
    isWebrtcUntouched()
  })

  it('asks the hub with the login that the host renewed last', async () => {
    const asked = vi.fn<typeof fetch>(async () => new Response('{"sid":"s"}'))
    vi.stubGlobal('fetch', asked)
    await opens()
    act(() => window.__dominevoEmbedPage?.setToken('renewed'))
    await settle()
    asked.mockClear()
    await player(A).talk?.askForSession({ camera: A, sid: null, signal: new AbortController().signal })
    expect(asked.mock.calls).toEqual([
      [`${HUB}/addon/stream-broker/talk/7/session`, expect.objectContaining({ headers: { Authorization: 'Bearer renewed' } })],
    ])
  })

  it('names the talk session in a header to a hub that takes it there', async () => {
    const asked = vi.fn<typeof fetch>(async () => new Response('{"sid":"s"}'))
    vi.stubGlobal('fetch', asked)
    await openPage(config(A, { media: true, hubFeatures: ['sound-only'] }))
    shows(A)
    asked.mockClear()
    await player(A).talk?.askForSession({ camera: A, sid: 's', signal: new AbortController().signal })
    expect(asked.mock.calls[0]?.[0]).toBe(`${HUB}/addon/stream-broker/talk/7/session`)
    expect(new Headers(asked.mock.calls[0]?.[1]?.headers).get('x-dominevo-talk-session')).toBe('s')
  })

  it('on WebRTC it talks as it always did', async () => {
    await openPage(config(A))
    await playing()
    setMic(true)
    await settle()
    expect(mic).toHaveBeenCalledTimes(1)
    expect(hubs[0]?.sent).toContainEqual({ path: 'intercom.startSession', input: { deviceId: A } })
    expect(held.voice).toEqual([])
  })
})

describe('a wall', () => {
  const WORDS = { 'talk-busy': 'Someone else is talking', 'talk-live': 'It needs the live picture', busy: 'The hub is busy' }
  const OFFER = { media: true, mediaChannel: true, mediaWords: WORDS, hubFeatures: [] }
  async function openWall(more: object = OFFER): Promise<void> {
    window.__DOMINEVO_GRID__ = {
      serverUrl: HUB, token: TOKEN, layout: 'auto', quality: 'auto', showName: true, showBadges: true, muted: true,
      paused: false, devices: [A, B], ...more,
    }
    render(createElement(EmbedGridPage))
    await settle()
  }
  const tile = (camera: number): HTMLElement => {
    const found = document.querySelector<HTMLElement>(`[data-device-id="${String(camera)}"]`)
    if (found === null) throw new Error('no such tile')
    return found
  }
  const press = (camera: number): void => {
    const button = tile(camera).querySelector<HTMLElement>('[aria-label="Talk"], [aria-label="Stop talk"]')
    if (button === null) throw new Error('no talk button')
    act(() => button.click())
  }
  const isPressed = (camera: number): boolean => tile(camera).querySelector('[aria-label="Stop talk"]') !== null
  const note = (camera: number): string | null => tile(camera).querySelector('[role="status"]')?.textContent ?? null

  it('has one talker at a time, over the media connection', async () => {
    await openWall()
    ;[A, B].forEach(shows)
    press(A)
    expect([isPressed(A), isPressed(B)]).toEqual([true, false])
    press(B)
    expect(held.voice).toEqual([['start', A], ['stop', A], ['start', B]])
    expect([isPressed(A), isPressed(B)]).toEqual([false, true])
    press(B)
    expect(held.voice.at(-1)).toEqual(['stop', B])
    expect([isPressed(A), isPressed(B)]).toEqual([false, false])
    isWebrtcUntouched()
  })

  it('says on the tile why it came to nothing, for a while', async () => {
    await openWall()
    ;[A, B].forEach(shows)
    press(A)
    hears(A, { state: 'refused', reason: 'busy', retryAfterS: 9, report: REPORT, obstacle: null })
    expect([note(A), note(B)]).toEqual(['Someone else is talking', null])
    expect(isPressed(A)).toBe(false)
    await settle(6_000)
    expect(note(A)).toBeNull()
  })

  it('shows no raw word to a person when the host has no sentence for it', async () => {
    await openWall()
    shows(A)
    press(A)
    hears(A, { state: 'refused', reason: 'failed', retryAfterS: null, report: REPORT, obstacle: null })
    expect(note(A)).toBeNull()
  })

  it('a paused tile says that it needs the picture, and opens nothing on WebRTC', async () => {
    await openWall({ ...OFFER, pausedIds: [A] })
    press(A)
    expect(note(A)).toBe('It needs the live picture')
    isWebrtcUntouched()
  })

  it('keeps the quality of a tile that is talked through, and gives it the new one afterwards', async () => {
    await openWall({ ...OFFER, hubFeatures: ['auto'] })
    ;[A, B].forEach(shows)
    press(A)
    act(() => window.__dominevoGrid?.setQuality('high'))
    await settle()
    expect([player(A).quality, player(B).quality]).toEqual(['low', 'high'])
    press(A)
    await settle()
    expect(player(A).quality).toBe('high')
  })

  it('asks the hub with the login that the host renewed: a wall outlives one', async () => {
    const asked = vi.fn<typeof fetch>(async () => new Response('{"sid":"s"}'))
    await openWall()
    vi.stubGlobal('fetch', asked)
    const ask = async (): Promise<unknown> => {
      asked.mockClear()
      await player(A).talk?.askForSession({ camera: A, sid: null, signal: new AbortController().signal })
      return new Headers(asked.mock.calls[0]?.[1]?.headers).get('Authorization')
    }
    expect(await ask()).toBe(`Bearer ${TOKEN}`)
    act(() => window.__dominevoEmbedPage?.setToken('renewed'))
    expect(await ask()).toBe('Bearer renewed')
  })

  it('names the talk session in a header to a hub that takes it there', async () => {
    const asked = vi.fn<typeof fetch>(async () => new Response('{"sid":"s"}'))
    await openWall({ ...OFFER, hubFeatures: ['sound-only'] })
    vi.stubGlobal('fetch', asked)
    await player(A).talk?.askForSession({ camera: A, sid: 's', signal: new AbortController().signal })
    expect(new Headers(asked.mock.calls[0]?.[1]?.headers).get('x-dominevo-talk-session')).toBe('s')
  })

  it('that was not offered the media connection talks over WebRTC', async () => {
    await openWall({})
    press(A)
    await settle()
    expect(mic).toHaveBeenCalledTimes(1)
    expect(held.voice).toEqual([])
  })
})
