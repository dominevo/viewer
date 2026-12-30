/**
 * planning#1368 — recordings over the hub's media connection, on the mounted page of one camera: what the host asks
 * reaches the player that is there, the host hears what it always heard, and no peer connection is made.
 */
import { act } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TimelineCommands, TimelineNews, ViewStart } from '@dominevo/ui-library/media-player'
import { config, FakePeer, installBrowser, openPage, playing, removeBrowser, said, settle } from './player-page-harness'

interface HeldPlayer {
  readonly start: ViewStart
  readonly onTimeline: (news: TimelineNews) => void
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
const AT = 1_700_000_000_000
let asked: unknown[][] = []
const asks =
  (what: string) =>
  (...values: unknown[]): void =>
    void asked.push([what, ...values.filter((value) => value !== undefined)])
const timeline: TimelineCommands = {
  seek: asks('seek'),
  scrubStart: asks('scrubStart'),
  scrubTo: asks('scrubTo'),
  scrubCommit: asks('scrubCommit'),
  setRate: asks('setRate'),
  pause: asks('pause'),
  resume: asks('resume'),
  step: asks('step'),
  goLive: asks('goLive'),
  warm: asks('warm'),
}

const player = (): HeldPlayer => {
  if (held.props === null) throw new Error('the media player is not on the page')
  return held.props
}
const controls = (): NonNullable<typeof window.__dominevoEmbed> => {
  if (window.__dominevoEmbed === undefined) throw new Error('no controls')
  return window.__dominevoEmbed
}
const says = (...news: TimelineNews[]): void => act(() => news.forEach((one) => player().onTimeline(one)))
const heard = (...types: string[]): unknown[] =>
  said.filter(({ type }) => types.includes(String(type))).map(({ type, state, positionMs }) => [type, state ?? positionMs])
const notes = (): unknown[] => said.filter((m) => m.type === 'liveNotes').map((m) => m.recorded)
const commands = (): string[] => asked.map(([what]) => String(what))

async function opens(more: object = {}): Promise<void> {
  await openPage(config(A, { media: true, target: { kind: 'profile', profile: 'mid' }, ...more }))
  const props = player()
  act(() => {
    props.onSession({
      opening: { drawnMs: 90, connectedMs: 40 },
      shownCodec: null,
      setQuality: () => undefined,
      setMuted: () => undefined,
      timeline,
      handOver: (reason: string, detail: string | null) => props.onHandOver(reason, detail, { drawnMs: null }),
    })
    props.onServed({ served: 'low', reduced: null })
    props.onState({ state: 'playing' })
  })
}

beforeEach(() => {
  installBrowser()
  held.props = null
  asked = []
  vi.stubGlobal('MediaSource', class extends EventTarget { static isTypeSupported = (): boolean => true })
  // jsdom counts no frames.
  Object.defineProperty(HTMLVideoElement.prototype, 'getVideoPlaybackQuality', {
    configurable: true,
    value: () => ({ totalVideoFrames: 0, droppedVideoFrames: 0 }),
  })
})
afterEach(removeBrowser)

describe('the timeline on the media connection', () => {
  it('asks the player for everything the host asks, and makes no peer connection', async () => {
    await opens()
    act(() => {
      controls().timelineWarm(AT)
      controls().playRecorded(A, AT, 'low')
      controls().seek(AT + 1)
      controls().scrubStart('d1')
      controls().scrubTo(AT + 2, 'fine', 40)
      controls().scrubCommit(AT + 3, 'd1')
      controls().setRate(0)
      controls().setRate(2)
      controls().stepFrame(-1, 's1')
      controls().goLive()
    })
    await settle(5_000)
    expect(asked.filter(([what]) => what !== 'setRate')).toEqual([
      ['warm', AT],
      ['seek', AT],
      ['seek', AT + 1],
      ['scrubStart', 'd1'],
      ['scrubTo', AT + 2, { mode: 'fine', velocity: 40 }],
      ['scrubCommit', AT + 3, 'd1'],
      ['pause'],
      ['resume'],
      ['step', -1, 's1'],
      ['goLive'],
    ])
    expect(asked).toContainEqual(['setRate', 2])
    expect(FakePeer.all).toEqual([])
    expect(said.filter((m) => m.step === 'transport').map((m) => m.transport)).toEqual(['media'])
  })

  it('opens at the moment the page was opened at', async () => {
    await opens({ initialSeekMs: AT })
    expect(player().start).toEqual({ kind: 'recorded', atMs: AT })
    expect(commands()).not.toContain('seek')
    expect(FakePeer.all).toEqual([])
  })

  it('tells the host what the WebRTC player tells it', async () => {
    await opens()
    act(() => controls().seek(AT))
    says({ kind: 'state', state: 'loading' }, { kind: 'position', atMs: AT + 40 }, { kind: 'state', state: 'playing' })
    act(() => player().onServed({ served: 'low', reduced: null }))
    says({ kind: 'state', state: 'ended' }, { kind: 'state', state: 'live' })
    expect(heard('recState', 'position', 'presented')).toEqual([
      ['recState', 'loading'],
      ['position', AT + 40],
      ['presented', AT + 40],
      ['recState', 'playing'],
      ['recState', 'ended'],
      ['recState', 'live'],
    ])
    expect(said.filter((m) => m.type === 'servedProfile')).toEqual([
      { type: 'servedProfile', profile: 'low', requested: 'mid' },
    ])
  })

  it('says a gap once, and not the pause of the player after it', async () => {
    await opens()
    act(() => controls().seek(AT))
    says({ kind: 'gap', atMs: AT, nextAtMs: AT + 9_000 }, { kind: 'state', state: 'paused' })
    expect(heard('recState')).toEqual([['recState', 'gap']])
  })

  it.each([
    ['command-unsupported', 'recorded-not-offered'],
    ['not-found', 'recorded-not-allowed'],
  ])('a refused recording (%s) stays on the picture, tells the host why and is in the log', async (reason, note) => {
    await opens()
    act(() => controls().seek(AT))
    says({ kind: 'refused', command: 'seek', reason })
    await settle(5_000)
    expect(notes().at(-1)).toBe(note)
    expect(heard('recState')).toEqual([['recState', 'error']])
    expect(FakePeer.all).toEqual([])
    expect(said.filter((m) => m.scope === 'recorded:session')).toEqual([
      expect.objectContaining({ data: { deviceId: A, what: 'seek', reason } }),
    ])
    act(() => controls().goLive())
    expect(notes().at(-1)).toBeNull()
    expect(heard('recState').at(-1)).toEqual(['recState', 'live'])
  })

  it('a view that leaves for WebRTC goes on in the recording, where it stood', async () => {
    await opens()
    act(() => controls().seek(AT))
    says({ kind: 'state', state: 'playing' }, { kind: 'position', atMs: AT + 700 })
    act(() => controls().setRate(0))
    act(() => controls().pictureInPictureRefused())
    const channel = await playing()
    const sent = channel.sent.join('\n')
    expect(sent).toContain(String(AT + 700))
    expect(sent).toMatch(/"rate":0/)
  })
})

describe('a page on WebRTC', () => {
  it('sends the timeline to its control channel, as ever', async () => {
    await openPage(config(A, { initialSeekMs: AT }))
    const channel = await playing()
    act(() => controls().seek(AT + 5_000))
    expect(held.props).toBeNull()
    expect(channel.sent.join('\n')).toContain(String(AT))
    expect(channel.sent.join('\n')).toContain(String(AT + 5_000))
    expect(said.filter((m) => m.type === 'liveNotes')).toEqual([])
  })
})
