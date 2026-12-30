/**
 * planning#1368 — a clip that a provider keeps, over the hub's media connection, on the mounted page of one camera. It
 * may wake a camera on battery, so what is counted here is how often the player is told to open one: once per press.
 */
import { act } from '@testing-library/react'
import { createElement, StrictMode } from 'react'
import { render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClipCommands, ClipNews, TimelineCommands, TimelineNews, ViewStart } from '@dominevo/ui-library/media-player'
import { playbackCommandToMessage } from '../../../../src/lib/live-control-map'
import { EmbedPlayerPage } from '../EmbedPlayerPage'
import { config, FakePeer, installBrowser, openPage, removeBrowser, said, settle } from './player-page-harness'

interface HeldPlayer {
  readonly start: ViewStart
  readonly isAsked: boolean
  readonly reconnectSignal: number
  readonly onTimeline: (news: TimelineNews) => void
  readonly onClip: (news: ClipNews) => void
  readonly onVideoElement: (video: HTMLVideoElement | null) => void
  readonly onSession: (session: object | null) => void
  readonly onState: (state: object) => void
  readonly onServed: (picture: object) => void
  readonly onHandOver: (reason: string, detail: string | null, report: object) => void
}
const held = vi.hoisted(() => ({ props: null as HeldPlayer | null }))

vi.mock('@dominevo/sdk', async (original) => {
  const { fakeSystem } = await import('./fake-hub')
  return { ...(await original<object>()), createSystem: fakeSystem }
})
vi.mock('@dominevo/ui-library/media-player', async (original) => ({
  ...(await original<object>()),
  MediaLivePlayer: (props: HeldPlayer) => {
    held.props = props
    return createElement('video', { ref: props.onVideoElement })
  },
}))

const A = 7
const EPOCH = 1_700_000_000_000
const OF_A = { initialClipId: 'file-1', initialClipProvider: 'reolink', initialClipProfile: 'high' }
let asked: unknown[][] = []
const asks =
  (what: string) =>
  (...values: unknown[]): void =>
    void asked.push([what, ...values.filter((value) => value !== undefined)])
const timeline: TimelineCommands = {
  seek: asks('t.seek'),
  scrubStart: asks('t.scrubStart'),
  scrubTo: asks('t.scrubTo'),
  scrubCommit: asks('t.scrubCommit'),
  setRate: asks('t.setRate'),
  pause: asks('t.pause'),
  resume: asks('t.resume'),
  step: asks('t.step'),
  goLive: asks('t.goLive'),
  warm: asks('t.warm'),
}
const clip: ClipCommands = {
  open: asks('open'),
  seek: asks('seek'),
  scrubStart: asks('scrubStart'),
  scrubTo: asks('scrubTo'),
  scrubCommit: asks('scrubCommit'),
  setRate: asks('setRate'),
  pause: asks('pause'),
  resume: asks('resume'),
  step: asks('step'),
}

const player = (): HeldPlayer => {
  if (held.props === null) throw new Error('the media player is not on the page')
  return held.props
}
const page = (): NonNullable<typeof window.__dominevoEmbed> => {
  if (window.__dominevoEmbed === undefined) throw new Error('no controls')
  return window.__dominevoEmbed
}
const says = (...news: ClipNews[]): void => act(() => news.forEach((one) => player().onClip(one)))
const heard = (type: string): unknown[] => said.filter((m) => m.type === type)
const states = (): unknown[] => heard('recState').map((m) => Reflect.get(Object(m), 'state'))
const opens = (): unknown[][] => asked.filter(([what]) => what === 'open')
const lines = (): unknown[] => heard('log').filter((m) => Reflect.get(Object(m), 'scope') === 'clip:play')
const over = (more: Partial<Extract<ClipNews, { kind: 'over' }>> = {}): ClipNews => ({
  kind: 'over', reason: 'connection-lost', detail: null, offsetMs: 4_000, isFinal: false, ...more,
})

const session = (hasAskedForClip = false): object => ({
  opening: { drawnMs: 90, connectedMs: 40 },
  shownCodec: null,
  hasAskedForClip,
  setQuality: asks('setQuality'),
  setMuted: () => undefined,
  timeline,
  clip,
  handOver: (reason: string, detail: string | null) => player().onHandOver(reason, detail, { drawnMs: null }),
})
async function opened(more: object = {}): Promise<void> {
  await openPage(config(A, { media: true, target: { kind: 'profile', profile: 'mid' }, ...more }))
  act(() => player().onSession(session()))
}
const press = (id = 'file-1', offsetMs = 0): void => act(() => page().playClip(A, id, 'reolink', offsetMs, 'high'))

beforeEach(() => {
  installBrowser()
  held.props = null
  asked = []
  vi.stubGlobal('MediaSource', class extends EventTarget { static isTypeSupported = (): boolean => true })
  Object.defineProperty(HTMLVideoElement.prototype, 'getVideoPlaybackQuality', {
    configurable: true,
    value: () => ({ totalVideoFrames: 0, droppedVideoFrames: 0 }),
  })
})
afterEach(removeBrowser)

describe('a clip on the media connection', () => {
  it('is opened by the player that is there, and no peer connection is made', async () => {
    await opened()
    press()
    await settle(5_000)
    expect(opens()).toEqual([['open', { clipId: 'file-1', provider: 'reolink', offsetMs: 0 }]])
    expect(FakePeer.all).toEqual([])
  })

  it('a page opened on it starts with it, and asks nothing else', async () => {
    await opened(OF_A)
    expect(player().start).toEqual({ kind: 'clip', clipId: 'file-1', provider: 'reolink', offsetMs: 0 })
    expect(player().isAsked).toBe(true)
    expect([asked, FakePeer.all]).toEqual([[], []])
  })

  it('a page loaded again on it, by nobody, does not ask for it', async () => {
    await opened({ ...OF_A, unasked: true })
    expect(player().isAsked).toBe(false)
  })

  it('what is asked of it is asked in its own time', async () => {
    await opened()
    press()
    asked = []
    act(() => {
      page().seek(5_000)
      page().scrubStart('d1')
      page().scrubTo(6_000, 'fine', 40)
      page().scrubCommit(7_000, 'd1')
      page().setRate(0)
      page().setRate(2)
      page().stepFrame(-1, 's1')
    })
    expect(asked).toEqual([
      ['seek', 5_000],
      ['scrubStart', 'd1'],
      ['scrubTo', 6_000, { mode: 'fine', velocity: 40 }],
      ['scrubCommit', 7_000, 'd1'],
      ['pause'],
      ['setRate', 2],
      ['resume'],
      ['step', -1, 's1'],
    ])
  })

  it('tells the host with the words it knows, and never mixes its time with the wall clock', async () => {
    await opened()
    press()
    says(
      { kind: 'state', state: 'opening' },
      { kind: 'info', durationMs: null, audio: true, audioReason: null, incomplete: null },
      { kind: 'state', state: 'playing' },
      { kind: 'position', offsetMs: 1_200 },
      { kind: 'info', durationMs: 30_000, audio: false, audioReason: 'no-track', incomplete: 'stream-short' },
      { kind: 'state', state: 'paused' },
      { kind: 'state', state: 'ended' },
    )
    expect(states()).toEqual(['loading', 'playing', 'paused', 'ended'])
    expect(heard('position')).toEqual([{ type: 'position', positionMs: 1_200 }])
    expect(heard('presented')).toEqual([])
    expect(heard('clipDuration')).toEqual([{ type: 'clipDuration', clipId: 'file-1', durationMs: 30_000 }])
    expect(heard('clipAudio')).toEqual([
      { type: 'clipAudio', clipId: 'file-1', carried: true },
      { type: 'clipAudio', clipId: 'file-1', carried: false, reason: 'no-audio-track' },
    ])
    expect(heard('clipIncomplete')).toEqual([{ type: 'clipIncomplete', clipId: 'file-1', code: 'stream-short', reason: null }])
  })

  it('opening is no error, and says so when it takes long or the camera wakes', async () => {
    await opened()
    press()
    says({ kind: 'state', state: 'opening' })
    act(() => player().onState({ state: 'connecting', waitingFor: null }))
    const notes = (): unknown[] => heard('liveNotes').map((m) => Reflect.get(Object(m), 'recorded'))
    expect(notes()).toEqual([])
    await settle(5_000)
    expect(notes()).toEqual(['clip-opening'])
    act(() => player().onState({ state: 'connecting', waitingFor: 'waking' }))
    expect(notes()).toEqual(['clip-opening', 'clip-waking'])
    await settle(40_000)
    expect(states()).toEqual(['loading'])
    says({ kind: 'state', state: 'playing' })
    expect(notes().at(-1)).toBeNull()
  })

  it.each(['seek', 'scrubStart', 'step', 'setRate'])('%s refused: the clip goes on, and the bar goes back', async (command) => {
    await opened()
    press()
    says({ kind: 'state', state: 'playing' }, { kind: 'position', offsetMs: 2_000 })
    act(() => page().seek(20_000))
    said.length = 0
    says({ kind: 'refused', command, reason: 'command-unsupported' })
    expect(states()).toEqual([])
    if (command === 'seek' || command === 'scrubStart') expect(heard('position')).toEqual([{ type: 'position', positionMs: 2_000 }])
    expect(opens()).toHaveLength(1)
  })
})

describe('one press, one open', () => {
  it('neither a reconnect, a render, another quality nor the host making sure opens it again', async () => {
    await opened()
    press()
    says({ kind: 'state', state: 'playing' })
    act(() => {
      page().reconnect(true)
      page().reconnect()
      page().setTarget({ kind: 'profile', profile: 'low' })
      page().setStats(true)
      page().playClip(A, 'file-1', 'reolink', 0, 'high', true)
    })
    await settle(60_000)
    expect(opens()).toHaveLength(1)
  })

  it('a view made anew under it is not asked for by anybody', async () => {
    await opened()
    press()
    act(() => page().setStats(true))
    expect(player().start).toMatchObject({ kind: 'clip', clipId: 'file-1' })
    expect(player().isAsked).toBe(false)
  })

  it('the clip the page was opened on is spent once the hub was asked', async () => {
    await opened(OF_A)
    act(() => player().onSession(session(true)))
    act(() => player().onSession(null))
    act(() => page().setStats(true))
    expect(player().isAsked).toBe(false)
  })

  it('an effect that runs twice leaves it asked for, and tells the player nothing more', async () => {
    window.__DOMINEVO_EMBED__ = config(A, { media: true, target: { kind: 'profile', profile: 'mid' }, ...OF_A })
    render(createElement(StrictMode, null, createElement(EmbedPlayerPage)))
    await settle()
    act(() => player().onSession(session()))
    expect([player().isAsked, player().start.kind, opens()]).toEqual([true, 'clip', []])
  })

  it('over: the host hears why, nothing tries again, and each press opens it once where it stood', async () => {
    await opened()
    press()
    says({ kind: 'state', state: 'playing' }, { kind: 'position', offsetMs: 4_000 }, over())
    act(() => player().onState({ state: 'error', reason: 'connection-lost', isFinal: false }))
    expect(states()).toEqual(['playing', 'error'])
    expect(heard('state').at(-1)).toMatchObject({ state: 'error', message: 'clip-stopped', retry: 'never' })
    act(() => {
      page().reconnect(true)
      page().playClip(A, 'file-1', 'reolink', 0, 'high', true)
    })
    await settle(120_000)
    expect(opens()).toHaveLength(1)
    press('file-1', 4_000)
    expect(opens()).toHaveLength(2)
    says(over())
    // The retry control is a person as well.
    act(() => page().reconnect())
    expect(opens()).toHaveLength(3)
    expect(opens().at(-1)).toEqual(['open', { clipId: 'file-1', provider: 'reolink', offsetMs: 4_000 }])
  })

  it('the loop goes to its start and never opens it, however often the end is said again', async () => {
    await opened()
    press()
    const loops = (): void => act(() => page().playClip(A, 'file-1', 'reolink', 0, 'high', false, true))
    says({ kind: 'state', state: 'playing' }, { kind: 'state', state: 'ended' })
    loops()
    expect(asked.at(-1)).toEqual(['seek', 0])
    says({ kind: 'refused', command: 'seek', reason: 'command-unsupported' }, { kind: 'state', state: 'loading' }, { kind: 'state', state: 'ended' })
    asked = []
    loops()
    expect(asked).toEqual([])
  })

  it('the browser host says the loop as well', async () => {
    await opened()
    press()
    says({ kind: 'state', state: 'ended' })
    act(() => {
      const command = playbackCommandToMessage({ kind: 'playClip', deviceId: A, clipId: 'file-1', provider: 'reolink', offsetMs: 0, isLoop: true })
      window.dispatchEvent(new MessageEvent('message', { data: { type: 'embed-command', command } }))
    })
    expect(opens()).toHaveLength(1)
    expect(asked.at(-1)).toEqual(['seek', 0])
  })

  it('play at the end of a clip that cannot go back is a press: it is opened again', async () => {
    await opened()
    press()
    says({ kind: 'state', state: 'ended' })
    act(() => {
      page().setRate(0)
      page().setRate(1)
    })
    expect(opens()).toHaveLength(1)
    says({ kind: 'refused', command: 'seek', reason: 'command-unsupported' }, { kind: 'state', state: 'ended' })
    expect(opens()).toHaveLength(2)
  })

  it('another clip takes its place without an error of the first', async () => {
    await opened()
    press()
    says({ kind: 'state', state: 'playing' })
    press('file-2')
    says(over({ reason: 'left' }))
    expect(states()).toEqual(['playing'])
    expect(opens()).toHaveLength(2)
  })
})

describe('leaving it, and what it cannot have', () => {
  it('goes to live, or to a moment', async () => {
    await opened()
    press()
    act(() => page().goLive())
    expect(asked.at(-1)).toEqual(['t.goLive'])
    press()
    act(() => page().playRecorded(A, EPOCH, 'mid'))
    expect(asked).toContainEqual(['t.seek', EPOCH])
    says({ kind: 'position', offsetMs: 9 })
    expect(heard('position')).toEqual([])
  })

  it('a hub without clips: said, and the view stays', async () => {
    await opened({ ...OF_A, hubFeatures: ['live', 'recorded'] })
    says(over({ reason: 'command-unsupported', isFinal: true }))
    act(() => player().onState({ state: 'error', reason: 'command-unsupported', isFinal: true }))
    expect(heard('state').at(-1)).toMatchObject({ message: 'clip-old-hub', retry: 'never' })
    await settle(5_000)
    expect(FakePeer.all).toEqual([])
  })

  it('a clip that is not there does not take the camera away', async () => {
    await opened()
    press()
    says(over({ reason: 'not-found', isFinal: true }))
    act(() => player().onState({ state: 'error', reason: 'not-found', isFinal: true }))
    expect(heard('state').at(-1)).toMatchObject({ message: 'clip-unavailable', retry: 'never' })
  })

  it('nothing in it moves the view to WebRTC', async () => {
    await opened()
    press()
    act(() => page().startLiveCapture())
    await settle(5_000)
    expect(FakePeer.all).toEqual([])
  })

  it('says one line for its opening and one for its end, without its address', async () => {
    await opened()
    press()
    says({ kind: 'state', state: 'opening' }, { kind: 'state', state: 'playing' }, over())
    expect(lines()).toHaveLength(2)
    expect(lines()).toMatchObject([
      { msg: 'clip opened', data: { deviceId: A } },
      { msg: 'clip over', data: { deviceId: A, reason: 'connection-lost', offsetMs: 4_000, wasDrawn: true } },
    ])
    expect(JSON.stringify(lines())).not.toContain('file-1')
  })
})

describe('what the clip allows', () => {
  /** What a real camera said: its length is not known, and life is its fastest speed. */
  const REAL = { kind: 'info', durationMs: null, audio: true, audioReason: null, incomplete: null, seekBack: true, drag: false, rates: [0.25, 0.5, 1] } as const

  it('is told to the host as the hub said it, and not by an older hub', async () => {
    await opened()
    press()
    says({ kind: 'info', durationMs: null, audio: true, audioReason: null, incomplete: null })
    expect(heard('clipAllows')).toEqual([])
    says(REAL)
    expect(heard('clipAllows')).toEqual([{ type: 'clipAllows', clipId: 'file-1', seekBack: true, rates: [0.25, 0.5, 1] }])
    expect(heard('clipDuration')).toEqual([])
  })

  it('without pictures under the finger a drag asks for its last place only', async () => {
    await opened()
    press()
    says(REAL, { kind: 'state', state: 'playing' })
    asked = []
    act(() => {
      page().scrubStart('d1')
      page().scrubTo(6_000)
      page().scrubCommit(7_000, 'd1')
    })
    expect(asked).toEqual([['scrubCommit', 7_000, 'd1']])
  })

  it('one that cannot go back is opened again by play at its end, without asking for the way back', async () => {
    await opened()
    press()
    says({ ...REAL, seekBack: false }, { kind: 'state', state: 'ended' })
    act(() => page().playClip(A, 'file-1', 'reolink', 0, 'high', false, true))
    expect(opens()).toHaveLength(1)
    act(() => {
      page().setRate(0)
      page().setRate(1)
    })
    expect(opens()).toHaveLength(2)
    expect(asked.filter(([what]) => what === 'seek')).toEqual([])
  })

  it('the speed is the one it has: told when it changes, when it is less, and when it was refused', async () => {
    await opened()
    press()
    says(REAL, { kind: 'state', state: 'playing' })
    const rates = (): unknown[] => heard('clipRate')
    act(() => page().setRate(2))
    says({ kind: 'rate', rate: 1 })
    expect(rates()).toEqual([{ type: 'clipRate', clipId: 'file-1', rate: 1 }])
    says({ kind: 'rate', rate: 0.5 }, { kind: 'info', durationMs: null, audio: true, audioReason: 'rate', incomplete: null })
    act(() => page().setRate(0.25))
    says({ kind: 'refused', command: 'setRate', reason: 'command-unsupported' })
    expect(rates().slice(1)).toEqual([
      { type: 'clipRate', clipId: 'file-1', rate: 0.5 },
      { type: 'clipRate', clipId: 'file-1', rate: 0.5 },
    ])
  })

  it('a silence of its speed names the speed it has', async () => {
    await opened()
    press()
    act(() => page().setRate(4))
    // The word on the sound may come first.
    says({ kind: 'state', state: 'opening' }, { ...REAL, audio: false, audioReason: 'rate' }, { kind: 'rate', rate: 2 })
    expect(heard('clipAudio').at(-1)).toMatchObject({ reason: 'rate', rate: 2 })
  })
})

describe('a jump while somebody else has the camera', () => {
  const recorded = (): unknown[] => heard('liveNotes').map((m) => Reflect.get(Object(m), 'recorded'))
  const jumps = async (): Promise<void> => {
    await opened()
    press()
    says({ kind: 'state', state: 'playing' }, { kind: 'position', offsetMs: 2_000 })
    act(() => page().scrubCommit(9_000, 'd1'))
    says({ kind: 'state', state: 'loading' })
    said.length = 0
    says({ kind: 'refused', command: 'scrubCommit', reason: 'busy' }, { kind: 'state', state: 'paused' })
  }

  it('stands paused at its picture, and says why', async () => {
    await jumps()
    expect(states().at(-1)).toBe('paused')
    expect(heard('position')).toEqual([{ type: 'position', positionMs: 2_000 }])
    expect(recorded().at(-1)).toBe('clip-jump-busy')
    await settle(60_000)
    expect(recorded().at(-1)).toBe('clip-jump-busy')
    expect(opens()).toHaveLength(1)
  })

  it('play asks for it again, although nobody paused it, and the sentence goes', async () => {
    await jumps()
    asked = []
    act(() => page().setRate(1))
    expect(asked).toEqual([['resume']])
    says({ kind: 'state', state: 'loading' })
    expect(recorded().at(-1)).toBeNull()
  })

  it('another jump plays by itself', async () => {
    await jumps()
    asked = []
    act(() => page().scrubCommit(5_000, 'd2'))
    expect(asked).toEqual([['scrubCommit', 5_000, 'd2']])
    says({ kind: 'state', state: 'playing' })
    expect([states().at(-1), recorded().at(-1)]).toEqual(['playing', null])
  })

  it('a person who paused it finds it paused, and at its end it is not opened again', async () => {
    await opened()
    press()
    says({ kind: 'state', state: 'ended' })
    act(() => {
      page().setRate(0)
      page().setRate(1)
    })
    asked = []
    says({ kind: 'refused', command: 'seek', reason: 'busy' }, { kind: 'state', state: 'paused' })
    expect(opens()).toHaveLength(0)
    act(() => page().setRate(1))
    expect(asked).toEqual([['resume']])
  })

  it('leaving the clip takes the sentence with it', async () => {
    await jumps()
    act(() => page().goLive())
    expect(recorded().at(-1)).toBeNull()
  })
})
