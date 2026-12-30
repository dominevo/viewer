/** A data channel keeps the contract of the socket (planning#1368), so the session above it is the same. */
import { MEDIA_CHANNEL_OFFER_MAX_CHARS, MEDIA_CHANNEL_OPEN_MAX_MS, MEDIA_SUBPROTOCOL } from '@dominevo/types/media-protocol'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CLOSE_GRACE_MS, dialDataChannel } from '../dial-data-channel'
import { FakePeer, lastPeer, installPeers } from './fake-peer'

beforeEach(() => {
  vi.useFakeTimers()
  installPeers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function dial(ask: (offer: string) => Promise<string | null> = async () => 'the-answer') {
  const heard: (string | Uint8Array)[] = []
  const closed = vi.fn<(code: number | null) => void>()
  const onOpen = vi.fn()
  const asked = vi.fn(ask)
  const carrier = dialDataChannel({ ask: asked, onOpen }, { message: (data) => void heard.push(data), closed })
  return { carrier, heard, closed, onOpen, asked, ...lastPeer() }
}
const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0)

it('is one channel that keeps the order and loses nothing, and calls nobody but the hub', async () => {
  const { carrier, peer, channel, asked } = dial()
  await settle()
  expect(carrier.kind).toBe('datachannel')
  expect(peer.config).toEqual({ iceServers: [] })
  expect(peer.channels).toHaveLength(1)
  expect(channel.label).toBe(MEDIA_SUBPROTOCOL)
  expect(channel.options ?? {}).toEqual({})
  expect(channel.binaryType).toBe('arraybuffer')
  expect(asked.mock.calls).toEqual([['the-offer']])
  expect(peer.answers).toEqual([{ type: 'answer', sdp: 'the-answer' }])
})

it('keeps what is said before it is open, and gives both kinds of message', async () => {
  const { carrier, channel, heard } = dial()
  carrier.send('hello')
  await settle()
  expect(channel.sent).toEqual([])
  channel.opens()
  carrier.send('open')
  expect(channel.sent).toEqual(['hello', 'open'])
  channel.hears('welcome')
  channel.hears(new Uint8Array([1, 2]).buffer)
  expect(heard).toEqual(['welcome', new Uint8Array([1, 2])])
})

it('says how much has not left yet, so that a voice is not queued behind it', async () => {
  const { carrier, channel } = dial()
  await settle()
  channel.opens()
  expect(carrier.waitingBytes).toBe(0)
  channel.bufferedAmount = 5_000
  expect(carrier.waitingBytes).toBe(5_000)
})

it('says how long each step took, once it is open', async () => {
  const { channel, onOpen } = dial(async () => {
    await vi.advanceTimersByTimeAsync(40)
    return 'the-answer'
  })
  await settle()
  expect(onOpen).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(30)
  channel.opens()
  expect(onOpen.mock.calls).toEqual([[{ offerMs: 0, answerMs: 40, openMs: 70 }]])
})

it('lets the last word leave before it closes, and tells its end afterwards, as a socket does', async () => {
  const { carrier, channel, peer, closed } = dial()
  await settle()
  channel.opens()
  carrier.send('bye')
  carrier.close(1000)
  expect(channel.sent).toEqual(['bye'])
  expect(channel.readyState).toBe('closing')
  expect(peer.closed).toBe(0)
  await settle()
  // Who closes says why itself, first.
  expect(closed).not.toHaveBeenCalled()
  channel.closes()
  expect(closed).not.toHaveBeenCalled()
  await settle()
  expect(closed.mock.calls).toEqual([[null]])
  expect(peer.closed).toBe(1)
})

it('does not wait for ever for a hub that is gone', async () => {
  const { carrier, channel, peer, closed } = dial()
  await settle()
  channel.opens()
  carrier.close(1000)
  await vi.advanceTimersByTimeAsync(CLOSE_GRACE_MS)
  expect(peer.closed).toBe(1)
  expect(closed.mock.calls).toEqual([[null]])
})

it.each([
  ['the hub refuses', async () => null],
  ['the host fails', async () => Promise.reject(new Error('x'))],
])('ends at once, without a code, when %s', async (_name, ask) => {
  const { peer, closed } = dial(ask)
  await settle()
  expect(closed.mock.calls).toEqual([[null]])
  expect(peer.closed).toBe(1)
  expect(peer.answers).toEqual([])
})

it('sends no offer that the hub does not read', async () => {
  FakePeer.offer = 'x'.repeat(MEDIA_CHANNEL_OFFER_MAX_CHARS + 1)
  const { asked, closed } = dial()
  await settle()
  expect(asked).not.toHaveBeenCalled()
  expect(closed).toHaveBeenCalledTimes(1)
})

it('ends a set-up that takes longer than the hub gives it, and one that is open stays', async () => {
  const late = dial()
  await vi.advanceTimersByTimeAsync(MEDIA_CHANNEL_OPEN_MAX_MS - 1)
  expect(late.closed).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(late.closed.mock.calls).toEqual([[null]])
  expect(late.peer.closed).toBe(1)
  const open = dial()
  await settle()
  open.channel.opens()
  await vi.advanceTimersByTimeAsync(10 * MEDIA_CHANNEL_OPEN_MAX_MS)
  expect(open.closed).not.toHaveBeenCalled()
})

it('drops an answer that comes after it was given up', async () => {
  let give: (answer: string) => void = () => undefined
  const { carrier, peer, closed } = dial(() => new Promise((resolve) => (give = resolve)))
  await settle()
  carrier.close(1000)
  give('late')
  await settle()
  expect(peer.answers).toEqual([])
  expect(peer.closed).toBe(1)
  expect(closed).toHaveBeenCalledTimes(1)
})

it('tells its end once, whatever ends it', async () => {
  const { carrier, peer, channel, closed } = dial()
  await settle()
  channel.opens()
  // A browser may say this and never close the channel.
  peer.fails()
  await settle()
  expect(closed).toHaveBeenCalledTimes(1)
  channel.closes()
  carrier.close(1000)
  carrier.send('after')
  await vi.advanceTimersByTimeAsync(CLOSE_GRACE_MS)
  expect(closed.mock.calls).toEqual([[null]])
  expect(peer.closed).toBe(1)
  expect(channel.sent).toEqual([])
})
