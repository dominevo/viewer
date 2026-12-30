/**
 * planning#1368 — the guard: with the Dominevo protocol chosen, nothing a host asks and nothing that goes wrong makes a
 * WebRTC connection. The whole media player is the real one here. On an http address the media connection itself is a
 * data channel, which needs a peer connection: that one carries no picture and no sound, and is the only one allowed.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, render } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EmbedGridPage } from '../EmbedGridPage'
import { config, FakePeer, HUB, installBrowser, openPage, removeBrowser, said, settle, TOKEN } from './player-page-harness'

vi.mock('@dominevo/sdk', async (original) => {
  const { fakeSystem } = await import('./fake-hub')
  return { ...(await original<object>()), createSystem: fakeSystem }
})

const AT = 1_790_000_000_000
/** Tracks and transceivers asked of any peer connection. */
let mediaAsked = 0

beforeEach(() => {
  installBrowser()
  mediaAsked = 0
  const counted = (): object => {
    mediaAsked += 1
    return {}
  }
  vi.spyOn(FakePeer.prototype, 'addTrack').mockImplementation(counted)
  vi.spyOn(FakePeer.prototype, 'addTransceiver').mockImplementation(counted)
  URL.createObjectURL = () => 'blob:picture'
  URL.revokeObjectURL = () => undefined
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined)
  vi.stubGlobal('MediaSource', class extends EventTarget { static isTypeSupported = (): boolean => true })
  Object.defineProperty(HTMLVideoElement.prototype, 'getVideoPlaybackQuality', {
    configurable: true,
    value: () => ({ totalVideoFrames: 0, droppedVideoFrames: 0 }),
  })
})
afterEach(() => {
  removeBrowser()
  delete window.__DOMINEVO_GRID__
})

/** The host answers every question of the page so, for a while. */
async function answersFor(refused: string, rounds = 60): Promise<void> {
  const answered = new Set<unknown>()
  for (let n = 0; n < rounds; n += 1) {
    for (const { type, requestId } of said.filter((m) => m.requestId !== undefined && !answered.has(m.requestId))) {
      answered.add(requestId)
      act(() => {
        if (type === 'channelRequest') window.__dominevoEmbedPage?.channelAnswer({ requestId, refused })
        if (type !== 'ticketRequest') return
        const isGiven = refused === 'address'
        window.__dominevoEmbedPage?.ticketAnswer(isGiven ? { requestId, ticket: 't' } : { requestId, refused })
      })
    }
    await settle(500)
  }
}

/** Every command a host has, in an order a person could use. */
async function everyCommand(): Promise<void> {
  const page = window.__dominevoEmbed
  if (page === undefined) throw new Error('no controls')
  const asks: readonly (() => void)[] = [
    () => page.setMuted(false),
    () => page.setTarget({ kind: 'adaptive' }),
    () => page.setTarget({ kind: 'profile', profile: 'high' }),
    () => page.setMic(true),
    () => page.setMic(false),
    () => page.startLiveCapture(),
    () => page.stopLiveCapture(),
    () => page.snapshot('s1'),
    () => page.playRecorded(7, AT, 'mid'),
    () => page.seek(AT + 1_000),
    () => page.setRate(2),
    () => page.setRate(0),
    () => page.stepFrame(1),
    () => page.scrubStart('d1'),
    () => page.scrubTo(AT + 2_000),
    () => page.scrubCommit(AT + 3_000),
    () => page.playClip(7, 'clip', 'provider', 0),
    () => page.startLiveCapture(),
    () => page.stopLiveCapture(),
    () => page.setMic(true),
    () => page.goLive(),
    () => page.reconnect(),
    () => page.reconnect(true),
  ]
  for (const ask of asks) {
    act(ask)
    await settle(50)
  }
}

const REFUSALS = ['switched-off', 'old-hub', 'restarting', 'FORBIDDEN', 'failed', 'address'] as const
const AUTO = { target: { kind: 'adaptive' }, hubFeatures: [] }

describe('the page of one camera with the Dominevo protocol', () => {
  it.each(REFUSALS)('makes no peer connection on https, whatever is asked, when the hub answers: %s', async (refused) => {
    await openPage(config(7, { media: true, ...AUTO }))
    await answersFor(refused, 10)
    await everyCommand()
    await answersFor(refused)
    expect(FakePeer.all).toEqual([])
    expect(said.some((m) => m.transport === 'webrtc')).toBe(false)
  })

  it.each(REFUSALS)('has only data channels on http, and nothing that carries a picture: %s', async (refused) => {
    await openPage(config(7, { media: true, mediaChannel: true, serverUrl: 'http://hub.test', ...AUTO }))
    await answersFor(refused, 10)
    await everyCommand()
    await answersFor(refused)
    expect(mediaAsked).toBe(0)
    expect(FakePeer.all.filter((peer) => !peer.closed).length).toBeLessThanOrEqual(1)
  })

  it.each([
    ['no media source', { media: true }, true],
    ['http without a channel', { media: true, serverUrl: 'http://hub.test' }, false],
  ])('makes none where there can be no picture: %s', async (_name, more, isWithoutSource) => {
    if (isWithoutSource) vi.stubGlobal('MediaSource', undefined)
    await openPage(config(7, more))
    await everyCommand()
    await settle(60_000)
    expect(FakePeer.all).toEqual([])
  })
})

describe('a wall with the Dominevo protocol', () => {
  const WALL = {
    serverUrl: HUB, token: TOKEN, layout: 'auto', quality: 'auto', showName: true, showBadges: true, muted: true,
    paused: false, devices: [1, 2, 3], media: true, mediaChannel: true, mediaWords: {}, hubFeatures: [],
  }
  async function everythingOnAWall(more: object, refused: string): Promise<void> {
    window.__DOMINEVO_GRID__ = { ...WALL, ...more }
    render(createElement(EmbedGridPage))
    await answersFor(refused, 10)
    const wall = window.__dominevoGrid
    if (wall === undefined) throw new Error('no wall')
    const asks: readonly (() => void)[] = [
      () => wall.setSpans({ 2: { cw: 2, ch: 2 } }),
      () => wall.setAudioOn([1, 2]),
      () => wall.setQuality('high'),
      () => wall.seek(AT),
      () => wall.setRate(0),
      () => wall.goLive(),
      () => wall.setPaused([1]),
      () => wall.setPaused([]),
      () => wall.setDevices([3, 1, 2, 4]),
      () => wall.setSpans({}),
      () => wall.reconnect(),
      () => document.querySelectorAll<HTMLElement>('[aria-label="Talk"]').forEach((button) => button.click()),
    ]
    for (const ask of asks) {
      act(ask)
      await settle(50)
    }
    await answersFor(refused, 30)
  }

  it.each(REFUSALS)('makes no peer connection on https: %s', async (refused) => {
    await everythingOnAWall({}, refused)
    expect(FakePeer.all).toEqual([])
  })

  it.each(['address', 'old-hub'])('has only data channels on http: %s', async (refused) => {
    await everythingOnAWall({ serverUrl: 'http://hub.test' }, refused)
    expect(mediaAsked).toBe(0)
  })

  it('makes none where there can be no picture', async () => {
    await everythingOnAWall({ serverUrl: 'http://hub.test', mediaChannel: false }, 'address')
    vi.stubGlobal('MediaSource', undefined)
    await settle(60_000)
    expect(FakePeer.all).toEqual([])
  })
})

it('of the media connection only the data channel knows peer connections, and nothing the WebRTC player', () => {
  const folder = join(__dirname, '../../live-media')
  const sources = readdirSync(folder)
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => ({ name, text: readFileSync(join(folder, name), 'utf8') }))
  expect(sources.filter(({ text }) => /new RTCPeerConnection|createPeer/.test(text)).map(({ name }) => name)).toEqual([
    'dial-data-channel.ts',
  ])
  expect(sources.filter(({ text }) => /CameraStreamPlayer|webrtcSession/.test(text))).toEqual([])
})
