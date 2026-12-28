import { afterEach, expect, it, vi } from 'vitest'
import type { TicketRequest } from '../../../../src/live/page-ticket'
import { canReach, createPageMedia } from '../page-media'

afterEach(() => vi.unstubAllGlobals())

it('reaches a hub over https only', () => {
  expect(canReach('https://hub.test:4443')).toBe(true)
  expect(canReach('HTTPS://hub.test')).toBe(true)
  expect(canReach('http://hub.test')).toBe(false)
})

it('asks for nothing until a camera wants the connection, and keeps that one for the next camera', async () => {
  const asked: TicketRequest[] = []
  const media = createPageMedia((request) => void asked.push(request))
  const link = media.linkTo('https://hub.test')
  expect(media.linkTo('https://hub.test')).toBe(link)
  expect(asked).toEqual([])
  link.warmUp()
  await vi.waitFor(() => expect(asked.map(({ reason }) => reason)).toEqual(['warm-up']))
  media.close()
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
  const posts: TicketRequest[] = []
  const media = createPageMedia((request) => void posts.push(request))
  media.linkTo('https://hub.test').warmUp()
  await vi.waitFor(() => expect(posts).toHaveLength(1))
  media.ticketAnswer({ requestId: posts[0]?.requestId, ticket: 'only-once' })
  await vi.waitFor(() => expect(dialled).toHaveLength(1))
  expect(dialled[0]).toBe('wss://hub.test/addon/stream-broker/live-ws?ticket=only-once')
  expect(JSON.stringify(posts)).not.toContain('only-once')
  media.close()
})
