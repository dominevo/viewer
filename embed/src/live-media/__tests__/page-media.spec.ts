import { afterEach, expect, it, vi } from 'vitest'
import type { TicketRequest } from '../../../../src/live/page-ticket'
import { canReach, createPageMedia } from '../page-media'

afterEach(() => vi.unstubAllGlobals())

it('reaches a hub over https only', () => {
  expect(canReach('https://hub.test:4443')).toBe(true)
  expect(canReach('HTTPS://hub.test')).toBe(true)
  expect(canReach('http://hub.test')).toBe(false)
})

it('knows before a camera is opened what keeps it from the media connection', async () => {
  const none = createPageMedia(() => undefined)
  expect(none.limit('https://hub.test')).toBe('no-media-source')
  vi.stubGlobal('MediaSource', class { static isTypeSupported = (): boolean => true })
  const asked: TicketRequest[] = []
  const media = createPageMedia((request) => void asked.push(request))
  expect(media.limit('http://hub.test')).toBe('insecure-address')
  expect(media.limit('https://hub.test')).toBeNull()
  expect(asked).toEqual([])
  media.linkTo('https://hub.test').warmUp()
  await vi.waitFor(() => expect(asked).toHaveLength(1))
  media.ticketAnswer({ requestId: asked[0]?.requestId, refused: 'NOT_FOUND' })
  await vi.waitFor(() => expect(media.limit('https://hub.test')).toBe('hub-cannot'))
  // Another hub is another question.
  expect(media.limit('https://other.test')).toBeNull()
  media.close()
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

it('lets go of the connection when the small window over a hidden page closes', async () => {
  vi.useFakeTimers()
  const media = createPageMedia(() => undefined)
  const link = media.linkTo('https://hub.test')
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
