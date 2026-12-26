/**
 * planning#1368 — the player page waits without a camera, takes one, changes it and gives it back.
 */
import { act } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parsePageCameraReport, PAGE_CAP_WAITING, WAITING_PAGE_CONFIG } from '../../../../src/live/page-camera'
import { PIP_MODE_WATCH_SCRIPT } from '../../../../src/live/pip-request'
import { RETIRED_HUB_LINGER_MS } from '../../embed/use-page-camera'
import { StepWatch } from '../../playback/step-watch'
import { answers, hubs } from './fake-hub'
import {
  config,
  FakePeer,
  FakeStream,
  FakeTrack,
  host,
  HUB,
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

vi.mock('@dominevo/sdk', async (original) => {
  const { fakeSystem } = await import('./fake-hub')
  return { ...(await original<object>()), createSystem: fakeSystem }
})

const A = 7
const B = 8

beforeEach(installBrowser)
afterEach(removeBrowser)

const take = (request: string, deviceId: number, more: object = {}): void =>
  host.takeCamera({ request, config: config(deviceId, more) })

function openMicrophone(): FakeTrack {
  const mic = new FakeTrack('audio')
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), {
    mediaDevices: { getUserMedia: async () => new FakeStream([mic]) },
  }))
  answers.set('intercom.startSession', () => ({ sessionId: 'talk', sdpOffer: 'v=0' }))
  return mic
}

/** Nothing of a camera is running: what is asked, listened to, drawn or timed. */
async function expectIdle(libraryPolls = 0): Promise<void> {
  const calls = hubs.flatMap((hub) => hub.calls).length
  const connections = FakePeer.all.length
  const messages = said.length
  await settle(30_000)
  expect(document.querySelector('video')).toBeNull()
  expect(window.__dominevoEmbed).toBeUndefined()
  expect(FakePeer.all.every((peer) => peer.closed)).toBe(true)
  expect(FakePeer.all).toHaveLength(connections)
  expect(hubs.flatMap((hub) => [...hub.listeners])).toEqual([])
  expect(hubs.flatMap((hub) => hub.calls)).toHaveLength(calls)
  expect(said).toHaveLength(messages)
  expect(vi.getTimerCount()).toBe(libraryPolls)
}

describe('waiting', () => {
  it('says it waits, and holds nothing: no hub, no player, no timer', async () => {
    await openPage(WAITING_PAGE_CONFIG)
    expect(said).toHaveLength(1)
    const report = parsePageCameraReport(JSON.stringify(said[0]))
    expect(report).toMatchObject({ request: null, deviceId: null })
    expect(report?.caps).toContain(PAGE_CAP_WAITING)
    expect(hubs).toEqual([])
    await expectIdle()
  })

  it('ignores what is meant for a camera', async () => {
    await openPage(WAITING_PAGE_CONFIG)
    act(() => {
      window.__dominevoEmbedPage?.setDevice({ deviceId: A })
      window.__dominevoEmbedPage?.setToken('renewed')
    })
    await expectIdle()
    take('r1', B)
    await settle()
    expect(hubs.flatMap((hub) => hub.calls).filter((call) => Reflect.get(Object(call.input), 'deviceId') === A)).toEqual([])
  })
})

describe('taking a camera', () => {
  it('answers before anything the new player says, and connects', async () => {
    await openPage(WAITING_PAGE_CONFIG)
    said.length = 0
    take('r1', A, { snapshot: 'data:image/jpeg;base64,QQ==' })
    expect(said[0]).toMatchObject({ type: 'pageCamera', request: 'r1', deviceId: A })
    expect(said.some((m) => m.type === 'liveOpen' && m.step === 'ready' && m.deviceId === A)).toBe(true)
    expect(said.some((m) => m.type === 'controlsReady')).toBe(true)
    await playing()
    expect(said.some((m) => m.type === 'state' && m.state === 'playing')).toBe(true)
    expect(hubs).toHaveLength(1)
  })

  it('draws in the box that came with the camera', async () => {
    await openPage(WAITING_PAGE_CONFIG)
    host.takeCamera({ request: 'r1', config: config(A), box: { w: 321, h: 123 } })
    const surface = videoElement().closest<HTMLElement>('[style*="321px"]')
    expect(surface?.style.height).toBe('123px')
  })

  it('refuses a camera it cannot read, waits, and repeats no secret', async () => {
    await openPage(config(A))
    said.length = 0
    host.takeCamera({ request: 'r1', config: { ...config(B), target: { kind: TOKEN } } })
    expect(host.cameras()).toEqual([['r1', null]])
    expect(typeof said[0]?.refused).toBe('string')
    expect(JSON.stringify(said)).not.toContain(TOKEN)
    await expectIdle()
  })

  it('does nothing for a command that asks for no answer', async () => {
    await openPage(config(A))
    said.length = 0
    host.takeCamera({ config: config(B) })
    expect(host.cameras()).toEqual([])
    expect(document.querySelector('video')).not.toBeNull()
  })
})

describe('giving it back', () => {
  it.each([
    ['one the page was loaded with', async () => openPage(config(A))],
    [
      'one it took',
      async () => {
        await openPage(WAITING_PAGE_CONFIG)
        take('r0', A)
      },
    ],
  ])('%s: a clean end that leaves nothing', async (_name, open) => {
    await open()
    await playing()
    said.length = 0
    host.giveBackCamera('r1')
    expect(said).toEqual([expect.objectContaining({ type: 'pageCamera', request: 'r1', deviceId: null })])
    await settle()
    expect(hubs[0]?.calls.some((call) => call.path === 'webrtcSession.closeSession')).toBe(true)
    await expectIdle()
  })

  it('while it is still loading: the hub answer that comes later opens nothing', async () => {
    let answer: (value: object) => void = () => undefined
    answers.set('webrtcSession.handleOffer', () => new Promise((resolve) => (answer = resolve)))
    await openPage(config(A))
    act(() => window.__dominevoEmbed?.playRecorded(A, 1_700_000_000_000, 'low'))
    await settle(1000)
    expect(hubs[0]?.sent.at(-1)?.path).toBe('webrtcSession.handleOffer')
    said.length = 0
    host.giveBackCamera('r1')
    await act(async () => answer({ sessionId: 'late', sdpAnswer: 'v=0' }))
    await settle()
    // The move held for the channel is dropped without the failure it would otherwise be.
    expect(said).toHaveLength(1)
    expect(hubs[0]?.calls.at(-1)).toMatchObject({ path: 'webrtcSession.closeSession', input: { sessionId: 'late' } })
    await expectIdle()
  })

  it('during a reconnect: the connection being prepared behind the picture is closed too', async () => {
    await openPage(config(A))
    await playing()
    answers.set('webrtcSession.handleOffer', () => new Promise(() => undefined))
    act(() => window.__dominevoEmbed?.reconnect())
    await settle()
    expect(FakePeer.all).toHaveLength(2)
    host.giveBackCamera('r1')
    expect(FakePeer.all.map((peer) => peer.closed)).toEqual([true, true])
  })

  it('during a recording: position, gesture and press end with it', async () => {
    await openPage(config(A))
    const channel = await playing()
    act(() => {
      window.__dominevoEmbed?.measureGesture('g1')
      window.__dominevoEmbed?.playRecorded(A, 1_700_000_000_000, 'low')
      window.__dominevoEmbed?.setRate(4)
      window.__dominevoEmbed?.stepFrame(1, 'press')
      channel.hubSays({ t: 'state', state: 'playing' })
    })
    const forgotten = vi.spyOn(StepWatch.prototype, 'dispose')
    host.giveBackCamera('r1')
    expect(forgotten).toHaveBeenCalledOnce()
    const messages = said.length
    act(() => channel.hubSays({ t: 'position', epochMs: 1_700_000_001_000 }))
    expect(said).toHaveLength(messages)
    // KNOWN GAP, in the library's player and not in the page: "playing" makes it read the statistics, and when the
    // player goes during that read it starts its 250 ms first-picture poll afterwards, which nothing stops. The poll
    // finds no connection and says nothing. Make this 0 with the library version that cancels it.
    await expectIdle(1)
  })

  it('with the microphone open: it is closed, and the hub is told', async () => {
    const mic = openMicrophone()
    await openPage(config(A))
    await playing()
    act(() => window.__dominevoEmbed?.setMic(true))
    await settle()
    expect(mic.readyState).toBe('live')
    host.giveBackCamera('r1')
    expect(mic.readyState).toBe('ended')
    await settle()
    expect(hubs[0]?.sent).toContainEqual({
      path: 'intercom.stopSession',
      input: expect.objectContaining({ deviceId: A, sessionId: 'talk' }),
    })
    await expectIdle()
  })

  it('in picture in picture: the window closes, and the video keeps neither sound nor frame', async () => {
    await openPage(config(A, { muted: false }))
    await playing()
    const video = videoElement()
    const setMode = vi.fn()
    Object.assign(video, { webkitPresentationMode: 'picture-in-picture', webkitSetPresentationMode: setMode })
    expect(video.srcObject).not.toBeNull()
    host.giveBackCamera('r1')
    expect(setMode).toHaveBeenCalledWith('inline')
    expect(video.muted).toBe(true)
    expect(video.srcObject).toBeNull()
    expect(video.isConnected).toBe(false)
  })

  it('in picture in picture: the late word that the window closed is not heard on the next camera', async () => {
    await openPage(config(A))
    await playing()
    const video = videoElement()
    Object.assign(video, { webkitPresentationMode: 'inline', webkitSetPresentationMode: () => undefined })
    window.eval(PIP_MODE_WATCH_SCRIPT)
    const changed = (): boolean => video.dispatchEvent(new Event('webkitpresentationmodechanged'))
    const heard = (): number => said.filter((m) => m.type === 'pipmode').length
    changed()
    expect(heard()).toBe(1)
    take('r1', B)
    changed()
    expect(heard()).toBe(1)
  })

  it('takes the camera off the log context', async () => {
    await openPage(config(A))
    host.giveBackCamera('r1')
    said.length = 0
    const { emitHost } = await import('../../embed/host-bridge')
    emitHost({ type: 'log', scope: 's', msg: 'm' })
    expect(said).toEqual([{ type: 'log', scope: 's', msg: 'm' }])
    take('r2', B)
    said.length = 0
    emitHost({ type: 'log', scope: 's', msg: 'm' })
    expect(said).toEqual([{ type: 'log', scope: 's', msg: 'm', data: { deviceId: B } }])
  })
})

describe('A, none, B', () => {
  it('B starts from its own configuration, whatever A was left in', async () => {
    const posterA = 'data:image/jpeg;base64,QUFB'
    await openPage(config(A, { snapshot: posterA, muted: false, stats: true, initialSeekMs: 1_700_000_000_000 }))
    await playing()
    const videoOfA = videoElement()
    act(() => {
      window.__dominevoEmbed?.setTarget({ kind: 'profile', profile: 'high' })
      window.__dominevoEmbed?.setDeviceInfo({ rows: [{ label: 'name', value: 'only-for-A' }] })
      window.__dominevoEmbed?.playClip(A, 'clip-of-a', 'provider', 0)
      window.__dominevoEmbed?.setRate(8)
    })
    host.giveBackCamera('r1')
    said.length = 0
    take('r2', B)
    expect(videoElement()).not.toBe(videoOfA)
    expect(videoElement().srcObject).toBeNull()
    expect(document.body.innerHTML).not.toContain(posterA)
    const channel = await playing()
    expect(videoElement().muted).toBe(true)
    // Neither A's clip, nor its moment, nor its speed.
    expect(channel.sent.filter((raw) => /playClip|playRecorded|setRate|seek/.test(raw))).toEqual([])
    const offer = hubs[0]?.calls.filter((call) => call.path === 'webrtcSession.handleOffer').at(-1)
    expect(offer?.input).toMatchObject({ deviceId: B, target: { kind: 'adaptive' } })
    expect(said.filter((m) => 'deviceId' in m && m.deviceId === A)).toEqual([])
    expect(said.filter((m) => m.type === 'log' && Reflect.get(Object(m.data), 'deviceId') === A)).toEqual([])
  })

  it('the same hub and token: the connection is kept', async () => {
    await openPage(config(A))
    host.giveBackCamera('r1')
    take('r2', B)
    await settle(RETIRED_HUB_LINGER_MS)
    expect(hubs.map((hub) => [hub.tokens, hub.closed])).toEqual([[[TOKEN], false]])
  })

  it('a token renewed while it waits warms a new connection, and the next camera uses it', async () => {
    await openPage(config(A))
    host.giveBackCamera('r1')
    act(() => window.__dominevoEmbedPage?.setToken('renewed'))
    take('r2', B, { token: 'renewed' })
    await settle(RETIRED_HUB_LINGER_MS)
    expect(hubs.map((hub) => [hub.tokens, hub.closed])).toEqual([[[TOKEN], true], [['renewed'], false]])
  })

  describe.each([
    ['a renewed token', { token: 'renewed' }],
    ['another hub', { serverUrl: `${HUB}:4443` }],
  ])('straight from A to B with %s', (_name, more) => {
    const sessionsClosed = (): unknown[] =>
      (hubs[0]?.sent ?? []).filter((call) => call.path === 'webrtcSession.closeSession').map((call) => call.input)

    it('the hub is told A is over, and B does not wait for that', async () => {
      await openPage(config(A))
      await playing()
      take('r1', B, more)
      expect(hubs).toHaveLength(2)
      expect(host.cameras()).toEqual([['r1', B]])
      await settle()
      expect(hubs[1]?.calls.some((call) => call.path === 'webrtcSession.handleOffer')).toBe(true)
      expect(sessionsClosed()).toEqual([expect.objectContaining({ deviceId: A, sessionId: `session-${A}` })])
      expect(hubs[0]?.closed).toBe(false)
      await settle(RETIRED_HUB_LINGER_MS)
      expect(hubs.map((hub) => hub.closed)).toEqual([true, false])
    })

    it('with the microphone open, the hub is told that too', async () => {
      openMicrophone()
      await openPage(config(A))
      await playing()
      act(() => window.__dominevoEmbed?.setMic(true))
      await settle()
      take('r1', B, more)
      await settle()
      expect(hubs[0]?.sent).toContainEqual({
        path: 'intercom.stopSession',
        input: expect.objectContaining({ deviceId: A, sessionId: 'talk' }),
      })
    })

    it('a third camera at once: it stands, and A is still ended', async () => {
      await openPage(config(A))
      await playing()
      act(() => {
        window.__dominevoEmbedPage?.takeCamera({ request: 'r1', config: config(B, more) })
        window.__dominevoEmbedPage?.takeCamera({ request: 'r2', config: config(9, { ...more, token: 'newest' }) })
      })
      expect(host.cameras()).toEqual([['r1', B], ['r2', 9]])
      await settle()
      expect(sessionsClosed()).toHaveLength(1)
      await settle(RETIRED_HUB_LINGER_MS)
      expect(hubs.map((hub) => hub.closed)).toEqual([true, true, false])
      expect(FakePeer.all.filter((peer) => !peer.closed)).toHaveLength(1)
    })
  })

  it('A again is a new opening, not the old one resumed', async () => {
    await openPage(config(A))
    await playing()
    const video = videoElement()
    take('r1', A)
    expect(videoElement()).not.toBe(video)
    expect(said.filter((m) => m.type === 'liveOpen' && m.step === 'ready')).toHaveLength(2)
  })

  it('a swap inside A does not come back with the next camera', async () => {
    await openPage(config(A))
    act(() => window.__dominevoEmbedPage?.setDevice({ deviceId: 9, atMs: 1_700_000_000_000 }))
    take('r1', B)
    const channel = await playing()
    expect(channel.sent.filter((raw) => /playRecorded/.test(raw))).toEqual([])
    expect(newestPeer().closed).toBe(false)
    expect(hubs[0]?.calls.filter((call) => call.path === 'webrtcSession.handleOffer').at(-1)?.input).toMatchObject({ deviceId: B })
  })
})

it('two quick changes end on the second, and each answer names its request', async () => {
  await openPage(WAITING_PAGE_CONFIG)
  act(() => {
    window.__dominevoEmbedPage?.takeCamera({ request: 'r1', config: config(A) })
    window.__dominevoEmbedPage?.takeCamera({ request: 'r2', config: config(B) })
  })
  await playing()
  expect(host.cameras()).toEqual([[null, null], ['r1', A], ['r2', B]])
  expect(document.querySelectorAll('video')).toHaveLength(1)
  const border = said.findIndex((m) => m.request === 'r2')
  expect(said.slice(border).filter((m) => m.deviceId === A)).toEqual([])
  expect(FakePeer.all.filter((peer) => !peer.closed)).toHaveLength(1)
})

describe('in a browser frame', () => {
  const post = (source: Window | null, command: object): void =>
    act(() => void window.dispatchEvent(new MessageEvent('message', { source, data: { type: 'embed-command', command } })))

  it('only the frame that embeds the page can lend it a camera or take it away', async () => {
    const parent = document.body.appendChild(document.createElement('iframe')).contentWindow
    const stranger = document.body.appendChild(document.createElement('iframe')).contentWindow
    vi.spyOn(window, 'parent', 'get').mockReturnValue(Object(parent))
    await openPage(config(A))
    said.length = 0
    for (const source of [stranger, window, null]) {
      post(source, { kind: 'takeCamera', value: { request: 'x', config: config(B, { serverUrl: 'https://evil.test' }) } })
      post(source, { kind: 'giveBackCamera', value: { request: 'x' } })
    }
    expect(host.cameras()).toEqual([])
    expect(hubs).toHaveLength(1)
    post(parent, { kind: 'takeCamera', value: { request: 'r1', config: config(B) } })
    post(parent, { kind: 'giveBackCamera', value: { request: 'r2' } })
    expect(host.cameras()).toEqual([['r1', B], ['r2', null]])
    document.querySelectorAll('iframe').forEach((frame) => frame.remove())
  })
})

describe('older hosts and older pages', () => {
  it('a page loaded with a camera says nothing new, but for the capability', async () => {
    await openPage(config(A))
    await playing()
    expect(said.filter((m) => m.type === 'pageCamera')).toEqual([])
    const state = said.find((m) => m.type === 'state')
    expect(state?.caps).toEqual(['setDevice', 'setDevice.atMs', 'setToken', PAGE_CAP_WAITING])
  })

  it('an in-place swap still replaces the player on the same hub connection', async () => {
    await openPage(config(A))
    const video = videoElement()
    act(() => window.__dominevoEmbedPage?.setDevice({ deviceId: B }))
    expect(videoElement()).not.toBe(video)
    expect(hubs).toHaveLength(1)
  })
})
