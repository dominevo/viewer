/**
 * planning#1368 — a page opened on a clip asks the hub for the clip: its first offer says so, which is what keeps the
 * hub from dialling the camera, and the first word on the control channel is the clip.
 */
import { act } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildPlayerEmbedConfig } from '../../../../src/live/embed-player-config'
import { hubs } from './fake-hub'
import {
  config,
  FakePeer,
  host,
  HUB,
  installBrowser,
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
})
