import { afterEach, expect, it, vi } from 'vitest'
import { carrierTo, createPageMedia, type PageQuestion } from '../page-media'
import { FakePeer, lastPeer, installPeers } from './fake-peer'

afterEach(() => vi.unstubAllGlobals())

const withMediaSource = (): void =>
  void vi.stubGlobal('MediaSource', class { static isTypeSupported = (): boolean => true })

it('takes the socket for https, and the channel for http when its host opens one and the browser has them', () => {
  installPeers()
  expect(carrierTo('https://hub.test:4443', true)).toBe('websocket')
  expect(carrierTo('HTTPS://hub.test', false)).toBe('websocket')
  expect(carrierTo('http://hub.test', true)).toBe('datachannel')
  expect(carrierTo('http://hub.test', false)).toBeNull()
  expect(carrierTo('file:///x', true)).toBeNull()
  vi.stubGlobal('RTCPeerConnection', undefined)
  expect(carrierTo('http://hub.test', true)).toBeNull()
})

it('knows before a camera is opened what keeps it from the media connection', () => {
  const none = createPageMedia(() => undefined)
  expect(none.limit('https://hub.test', false)).toBe('no-media-source')
  withMediaSource()
  const asked: PageQuestion[] = []
  const media = createPageMedia((request) => void asked.push(request))
  expect(media.limit('http://hub.test', false)).toBe('insecure-address')
  expect(media.limit('https://hub.test', false)).toBeNull()
  expect(asked).toEqual([])
  media.close()
})

it('asks for nothing until a camera wants the connection, and keeps that one for the next camera', async () => {
  const asked: PageQuestion[] = []
  const media = createPageMedia((request) => void asked.push(request))
  const link = media.linkTo('https://hub.test', false)
  expect(media.linkTo('https://hub.test', false)).toBe(link)
  expect(asked).toEqual([])
  link.warmUp()
  await vi.waitFor(() => expect(asked).toEqual([expect.objectContaining({ reason: 'warm-up' })]))
  media.close()
})

it('lets go of the connection when the small window over a hidden page closes', async () => {
  vi.useFakeTimers()
  const media = createPageMedia(() => undefined)
  const link = media.linkTo('https://hub.test', false)
  const hidden = vi.spyOn(link, 'hidden')
  const video = document.body.appendChild(document.createElement('video'))
  const outside = vi.fn<() => Element | null>(() => video)
  Object.defineProperty(document, 'pictureInPictureElement', { configurable: true, get: outside })
  const away = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(hidden.mock.calls).toEqual([[true]])
  outside.mockReturnValue(null)
  // The event need not bubble.
  video.dispatchEvent(new Event('leavepictureinpicture'))
  expect(hidden.mock.calls).toEqual([[true], [false]])
  // A page that is looked at is not concerned.
  away.mockReturnValue(false)
  const visible = vi.spyOn(link, 'visible')
  video.dispatchEvent(new Event('webkitpresentationmodechanged'))
  expect(hidden).toHaveBeenCalledTimes(2)
  expect(visible).not.toHaveBeenCalled()
  media.close()
  away.mockReturnValue(true)
  video.dispatchEvent(new Event('leavepictureinpicture'))
  expect(hidden).toHaveBeenCalledTimes(2)
  away.mockRestore()
  Reflect.deleteProperty(document, 'pictureInPictureElement')
  video.remove()
  vi.useRealTimers()
})

it('puts the ticket in the address of the socket, and nowhere else', async () => {
  const dialled: string[] = []
  class Socket extends EventTarget {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    readyState = 0
    binaryType = ''
    constructor(url: string) {
      super()
      dialled.push(url)
    }
    send(): void {}
    close(): void {}
  }
  vi.stubGlobal('WebSocket', Socket)
  const posts: PageQuestion[] = []
  const media = createPageMedia((request) => void posts.push(request))
  media.linkTo('https://hub.test', false).warmUp()
  await vi.waitFor(() => expect(posts).toHaveLength(1))
  media.ticketAnswer({ requestId: posts[0]?.requestId, ticket: 'only-once' })
  await vi.waitFor(() => expect(dialled).toHaveLength(1))
  expect(dialled[0]).toBe('wss://hub.test/addon/stream-broker/live-ws?ticket=only-once')
  expect(JSON.stringify(posts)).not.toContain('only-once')
  media.close()
})

/** An http hub, and a host that answers for the channel. */
function atHome() {
  installPeers()
  withMediaSource()
  const posts: PageQuestion[] = []
  const media = createPageMedia((request) => void posts.push(request))
  const asked = async (count: number): Promise<PageQuestion> => {
    await vi.waitFor(() => expect(posts).toHaveLength(count))
    const question = posts[count - 1]
    if (question === undefined) throw new Error('nothing asked')
    return question
  }
  return { media, posts, asked, link: media.linkTo('http://hub.test', true) }
}

it('spends the ticket of an http hub through its host, and reads the set-up when it is open', async () => {
  const { media, asked, link } = atHome()
  expect(media.limit('http://hub.test', true)).toBeNull()
  const taken = link.acquire()
  media.ticketAnswer({ requestId: (await asked(1)).requestId, ticket: 'only-once' })
  const question = await asked(2)
  expect(question).toEqual({ type: 'channelRequest', requestId: 'channel-1', ticket: 'only-once', offer: 'the-offer' })
  media.channelAnswer({ requestId: 'channel-1', answer: 'the-answer' })
  const { peer, channel } = lastPeer()
  await vi.waitFor(() => expect(peer.answers).toHaveLength(1))
  expect(media.channelSetUp()).toBeNull()
  channel.opens()
  expect(media.channelSetUp()).toEqual({ offerMs: expect.any(Number), answerMs: expect.any(Number), openMs: expect.any(Number) })
  channel.hears(JSON.stringify({ t: 'welcome', limits: { streams: 4 } }))
  await expect(taken).resolves.toMatchObject({ ok: true, connection: { carrierKind: 'datachannel' } })
  media.close()
})

it('stays on the hub’s connection when the hub refuses the channel, and tries again after the pause of a socket', async () => {
  const { media, asked, link } = atHome()
  const taken = link.acquire()
  media.ticketAnswer({ requestId: (await asked(1)).requestId, ticket: 'one' })
  media.channelAnswer({ requestId: (await asked(2)).requestId, refused: 'address' })
  await expect(taken).resolves.toMatchObject({ ok: false, kind: 'failed', failure: 'no-connection' })
  expect(media.limit('http://hub.test', true)).toBeNull()
  void link.acquire()
  // The next ticket is asked for with this word, and the host then has the hub asked whether it is switched off.
  expect(await asked(3)).toMatchObject({ type: 'ticketRequest', reason: 'reconnect' })
  expect(FakePeer.made).toHaveLength(1)
  media.close()
})

it('does not reach an http hub for a host that opens no channel', () => {
  installPeers()
  withMediaSource()
  const media = createPageMedia(() => undefined)
  expect(media.limit('http://hub.test', false)).toBe('insecure-address')
  expect(media.linkTo('http://hub.test', false).limit).toBe('insecure-address')
  expect(media.linkTo('http://hub.test', true).limit).toBeNull()
  media.close()
})

it('keeps the connections of a wall apart, and lets one go without the others', () => {
  const media = createPageMedia(() => undefined)
  const first = media.linkTo('https://hub.test', false)
  const second = media.linkTo('https://hub.test', false, 1)
  expect(second).not.toBe(first)
  expect(media.linkTo('https://hub.test', false, 1)).toBe(second)
  const told = [first, second].map((link) => vi.spyOn(link, 'visible'))
  const closed = [first, second].map((link) => vi.spyOn(link, 'close'))
  document.dispatchEvent(new Event('visibilitychange'))
  expect(told.map((spy) => spy.mock.calls.length)).toEqual([1, 1])
  media.letGo(1)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(told.map((spy) => spy.mock.calls.length)).toEqual([2, 1])
  expect(closed.map((spy) => spy.mock.calls.length)).toEqual([0, 1])
  expect(media.linkTo('https://hub.test', false, 1)).not.toBe(second)
  media.close()
  expect(closed.map((spy) => spy.mock.calls.length)).toEqual([1, 1])
})
