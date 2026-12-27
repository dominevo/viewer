/**
 * planning#1368 — a page opened on a clip asks the hub for the clip: its first offer says so, which is what keeps the
 * hub from dialling the camera, and the first word on the control channel is the clip.
 */
import { act } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildPlayerEmbedConfig } from '../../../../src/live/embed-player-config'
import { playbackCommandToMessage } from '../../../../src/live/live-control-map'
import { hubs } from './fake-hub'
import {
  config,
  FakePeer,
  host,
  HUB,
  installBrowser,
  newestPeer,
  openPage,
  playing,
  removeBrowser,
  settle,
  TOKEN,
  type FakeChannel,
} from './player-page-harness'

vi.mock('@dominevo/sdk', async (original) => {
  const { fakeSystem } = await import('./fake-hub')
  return { ...(await original<object>()), createSystem: fakeSystem }
})

beforeEach(installBrowser)
afterEach(removeBrowser)

const CLIP = { initialClipId: 'file-1', initialClipProvider: 'recorder', initialClipProfile: 'mid' }
/** Built by the app's own builder: what it drops never reaches the page. */
const onClip = (deviceId: number): object =>
  buildPlayerEmbedConfig({
    serverUrl: HUB, token: TOKEN, deviceId, target: { kind: 'adaptive' }, muted: true, stats: false, ...CLIP,
  })

/** The `intent` of every offer made so far. */
const intents = (): unknown[] =>
  hubs.flatMap((hub) => hub.calls)
    .filter((call) => call.path === 'webrtcSession.handleOffer')
    .map((call) => /"intent":"(\w+)"/.exec(JSON.stringify(call.input))?.[1] ?? 'live')
const moves = (channel: FakeChannel): unknown[] =>
  channel.sent.map((raw) => JSON.parse(raw)).filter((m) => ['playClip', 'playRecorded', 'live'].includes(m.t))
const page = (): NonNullable<typeof window.__dominevoEmbed> => {
  if (window.__dominevoEmbed === undefined) throw new Error('no player on the page')
  return window.__dominevoEmbed
}

describe('a page opened on a clip', () => {
  it('loaded with it: never asks for live first', async () => {
    await openPage(onClip(7))
    const channel = await playing()
    expect(intents()).toEqual(['clip'])
    expect(moves(channel)).toMatchObject([{ t: 'playClip', deviceId: 7, clipId: 'file-1', profile: 'mid' }])
  })

  it('taking the camera with it: the same', async () => {
    await openPage({ waiting: true })
    host.takeCamera({ request: 'a', config: onClip(7) })
    const channel = await playing()
    expect(intents()).toEqual(['clip'])
    expect(moves(channel)).toMatchObject([{ t: 'playClip', clipId: 'file-1' }])
  })

  it('without one it opens live', async () => {
    await openPage(config(7))
    const channel = await playing()
    expect([intents(), moves(channel)]).toEqual([['live'], []])
  })

  it('the clip stays with the camera it was opened for', async () => {
    await openPage(onClip(7))
    await playing()
    act(() => window.__dominevoEmbedPage?.setDevice({ deviceId: 8 }))
    const channel = await playing()
    expect(intents()).toEqual(['clip', 'live'])
    expect(moves(channel)).toEqual([])
  })

  it.each([
    ['another clip', () => page().playClip(7, 'file-2', 'recorder', 0), { t: 'playClip', clipId: 'file-2' }],
    ['a moment', () => page().playRecorded(7, 1_763_460_000_000, 'mid'), { t: 'playRecorded' }],
  ])('%s asked for before there is a connection wins over it', async (_name, ask, expected) => {
    await openPage({ waiting: true })
    host.takeCamera({ request: 'a', config: onClip(7) })
    expect(FakePeer.all.flatMap((peer) => peer.channels)).toEqual([])
    act(ask)
    await settle()
    const sent = moves(await playing())
    expect(sent.filter((m) => JSON.stringify(m).includes('file-1'))).toEqual([])
    if (expected.t === 'playClip') expect(sent).toMatchObject([expected])
  })

  it('a clip asked for by the browser host, whose commands are messages, is played', async () => {
    await openPage(config(7))
    const channel = await playing()
    const ask = (fields: object): void =>
      act(() => {
        const command = { ...playbackCommandToMessage({ kind: 'playClip', deviceId: 7, clipId: 'file-2', provider: 'recorder', offsetMs: 500, profile: 'mid' }), ...fields }
        window.dispatchEvent(new MessageEvent('message', { data: { type: 'embed-command', command } }))
      })
    ask({ clipId: 3 })
    expect(moves(channel)).toEqual([])
    ask({})
    expect(moves(channel)).toMatchObject([{ t: 'playClip', deviceId: 7, clipId: 'file-2', offsetMs: 500, profile: 'mid' }])
  })

  describe('the host repeats the clip, "if it is not there"', () => {
    const repeat = (clipId = 'file-1'): void => act(() => page().playClip(7, clipId, 'recorder', 0, 'mid', true))
    /** The connection is up and its picture plays; the control channel is still opening. */
    const connected = async (): Promise<FakeChannel> => {
      await settle()
      const peer = newestPeer()
      await act(async () => peer.connect())
      const [channel] = peer.channels
      if (channel === undefined) throw new Error('no control channel')
      return channel
    }
    const opens = async (channel: FakeChannel): Promise<void> => {
      act(() => channel.open())
      await settle()
    }
    const clipIds = (channel: FakeChannel): unknown[] => moves(channel).map((m) => Reflect.get(Object(m), 'clipId'))

    it('after the channel opened: said once', async () => {
      await openPage(onClip(7))
      const channel = await playing()
      repeat()
      expect(clipIds(channel)).toEqual(['file-1'])
    })

    it('before the channel opened: said once', async () => {
      await openPage(onClip(7))
      const channel = await connected()
      repeat()
      await opens(channel)
      expect(clipIds(channel)).toEqual(['file-1'])
    })

    it('before the channel opened, and moved inside the clip since: the place is kept', async () => {
      await openPage(onClip(7))
      const channel = await connected()
      act(() => page().seek(12_000))
      repeat()
      await opens(channel)
      expect(moves(channel)).toMatchObject([{ t: 'playClip', clipId: 'file-1', offsetMs: 12_000 }])
    })

    it('the channel never opened: said once, on the next one', async () => {
      await openPage(onClip(7))
      const lost = await connected()
      act(() => page().reconnect())
      const channel = await connected()
      expect(channel).not.toBe(lost)
      await opens(channel)
      repeat()
      expect([clipIds(lost), clipIds(channel)]).toEqual([[], ['file-1']])
    })

    it('a new channel has not heard it: said once there', async () => {
      await openPage(onClip(7))
      await playing()
      act(() => page().reconnect())
      const channel = await playing()
      expect(clipIds(channel)).toEqual([])
      repeat()
      repeat()
      expect(clipIds(channel)).toEqual(['file-1'])
    })

    it('the hub could not open it: said again', async () => {
      await openPage(onClip(7))
      const channel = await playing()
      act(() => channel.hubSays({ t: 'state', state: 'error' }))
      repeat()
      expect(clipIds(channel)).toEqual(['file-1', 'file-1'])
    })

    it('another clip, or a page that went live since: said', async () => {
      await openPage(onClip(7))
      const channel = await playing()
      repeat('file-2')
      act(() => page().goLive())
      repeat('file-2')
      expect(clipIds(channel)).toEqual(['file-1', 'file-2', 'file-2'])
    })

    it('a tap on the same clip starts it again', async () => {
      await openPage(onClip(7))
      const channel = await playing()
      act(() => page().playClip(7, 'file-1', 'recorder', 0, 'mid'))
      expect(clipIds(channel)).toEqual(['file-1', 'file-1'])
    })
  })
})
