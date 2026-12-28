/**
 * @vitest-environment jsdom
 *
 * planning#1368: what the app knows of a hub before the first view opens: whether it offers the live connection. Asked
 * once per connection, only with that protocol chosen, and never in the way of the first picture.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { log } from '../../lib/logger.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { answerTicketRequest } from '../answer-ticket-request.js'
import {
  askLivePlane,
  forgetLivePlane,
  learnLivePlane,
  LIVE_PLANE_ASK_MAX_MS,
  LIVE_PLANE_WAIT_MS,
  type LivePlane,
  useLivePlaneStore,
} from '../live-plane.js'
import type { TicketAnswer } from '../page-ticket.js'
import { useLivePlaneQuestion } from '../use-live-plane-question.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('../../app/ServerProvider.js', () => {
  const getLiveToken = (): string => 'the-token'
  return { useServer: () => ({ getLiveToken }) }
})

const HUB = 'https://hub.test'
const plane = (): LivePlane => useLivePlaneStore.getState().plane
const response = (status: number, body: string | null = null): Response => new Response(body, { status })
const SWITCHED_OFF = '{"reason":"switched-off"}'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  forgetLivePlane()
  resetStubConnection()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the question to the hub', () => {
  it('goes to the route of the socket, signed, and never from a cache', async () => {
    const asked = vi.fn(async () => response(204))
    await askLivePlane(`${HUB}/`, 'the-token', asked)
    expect(asked).toHaveBeenCalledTimes(1)
    expect(asked).toHaveBeenCalledWith(
      `${HUB}/addon/stream-broker/live-ws`,
      expect.objectContaining({ method: 'GET', cache: 'no-store', headers: { Authorization: 'Bearer the-token' } }),
    )
  })

  it.each<[string, Response, LivePlane]>([
    ['204', response(204), 'offered'],
    ['404 with its reason', response(404, SWITCHED_OFF), 'off'],
    ['404 with nothing, a hub of before', response(404), 'unknown'],
    ['404 with another reason', response(404, '{"reason":"other"}'), 'unknown'],
    ['the admin page, a hub without the route', response(200, '<!doctype html>'), 'unknown'],
    ['401', response(401, '{"error":"Unauthorized"}'), 'unknown'],
    ['503', response(503, SWITCHED_OFF), 'unknown'],
  ])('%s', async (_name, answer, expected) => {
    expect(await askLivePlane(HUB, 'the-token', async () => answer)).toBe(expected)
  })

  it('no answer is not known, and it ends', async () => {
    expect(await askLivePlane(HUB, null, () => Promise.reject(new Error('down')))).toBe('unknown')
    const silent = askLivePlane(HUB, null, (_url, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))),
    )
    await vi.advanceTimersByTimeAsync(LIVE_PLANE_ASK_MAX_MS)
    expect(await silent).toBe('unknown')
  })
})

describe('when it is asked', () => {
  const fetched = vi.fn(async () => response(404, SWITCHED_OFF))
  const choose = (liveProtocol: 'hub' | 'webrtc'): void =>
    act(() => useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol } })))
  const settle = (): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(1)))
  beforeEach(() => {
    fetched.mockClear()
    vi.stubGlobal('fetch', fetched)
  })
  afterEach(() => choose('webrtc'))

  it('never with WebRTC chosen, and what was known goes with the choice', async () => {
    const app = renderHook(() => useLivePlaneQuestion())
    await settle()
    expect(fetched).not.toHaveBeenCalled()
    choose('hub')
    await settle()
    expect(fetched).toHaveBeenCalledTimes(1)
    expect(plane()).toBe('off')
    choose('webrtc')
    await settle()
    expect(plane()).toBe('unknown')
    expect(fetched).toHaveBeenCalledTimes(1)
    app.unmount()
  })

  it('once per connection: remembered while the app is away, asked again when it is back', async () => {
    choose('hub')
    setStubConnection({ state: 'connecting' })
    const app = renderHook(() => useLivePlaneQuestion())
    await settle()
    expect(fetched).not.toHaveBeenCalled()
    setStubConnection({ state: 'connected' })
    app.rerender()
    await settle()
    app.rerender()
    await settle()
    expect(fetched).toHaveBeenCalledTimes(1)
    setStubConnection({ state: 'connecting' })
    app.rerender()
    await settle()
    expect(plane()).toBe('off')
    fetched.mockResolvedValueOnce(response(204))
    setStubConnection({ state: 'connected' })
    app.rerender()
    await settle()
    expect(fetched).toHaveBeenCalledTimes(2)
    expect(plane()).toBe('offered')
  })

  it('nothing of one hub is left for the next', async () => {
    choose('hub')
    const app = renderHook(() => useLivePlaneQuestion())
    await settle()
    expect(plane()).toBe('off')
    app.unmount()
    expect(plane()).toBe('unknown')
  })

  it('an answer that comes after its connection ended counts for nothing', async () => {
    let answer: (plane: LivePlane) => void = () => undefined
    const over = learnLivePlane(() => new Promise((resolve) => void (answer = resolve)))
    over()
    answer('off')
    await settle()
    expect(plane()).toBe('unknown')
  })
})

describe('a view that opens', () => {
  const mint = vi.fn(async (): Promise<unknown> => ({ ticket: 'the-ticket' }))
  type Hub = Parameters<typeof answerTicketRequest>[1]
  const hub: Hub = Object.create(null, { trpcClient: { value: { auth: { mintSocketTicket: { mutate: mint } } } } })
  const NO_ROUTE = { data: { code: 'NOT_FOUND' } }
  let sent: TicketAnswer[] = []
  const open = (): void =>
    void answerTicketRequest({ type: 'ticketRequest', requestId: 'p', reason: 'open' }, hub, (answer) => sent.push(answer))
  const flush = (ms = 0): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
  beforeEach(() => {
    sent = []
    mint.mockClear()
    vi.spyOn(log, 'warn').mockImplementation(() => undefined)
  })

  it('does not wait when nothing was asked', async () => {
    open()
    await flush()
    expect(sent).toEqual([{ requestId: 'p', ticket: 'the-ticket' }])
  })

  it('waits for an answer that is on its way, and is told that the hub cannot', async () => {
    learnLivePlane(() => new Promise((resolve) => setTimeout(() => resolve('off'), 200)))
    open()
    await flush(199)
    expect(sent).toEqual([])
    // The ticket is asked for meanwhile: the wait costs nothing when the hub offers it.
    expect(mint).toHaveBeenCalledTimes(1)
    await flush(1)
    expect(sent).toEqual([{ requestId: 'p', refused: 'NOT_FOUND' }])
  })

  it('waits under a limit, and then opens', async () => {
    learnLivePlane(() => new Promise(() => undefined))
    open()
    await flush(LIVE_PLANE_WAIT_MS - 1)
    expect(sent).toEqual([])
    await flush(1)
    expect(sent).toEqual([{ requestId: 'p', ticket: 'the-ticket' }])
  })

  it('asks for no ticket where the plane is known to be off', async () => {
    learnLivePlane(async () => 'off')
    await flush()
    open()
    await flush()
    expect(sent).toEqual([{ requestId: 'p', refused: 'NOT_FOUND' }])
    expect(mint).not.toHaveBeenCalled()
  })

  it('a hub without the route is remembered, also when the question ends without an answer', async () => {
    mint.mockRejectedValue(NO_ROUTE)
    learnLivePlane(() => new Promise((resolve) => setTimeout(() => resolve('unknown'), LIVE_PLANE_WAIT_MS + 1)))
    open()
    await flush(LIVE_PLANE_WAIT_MS)
    expect(sent).toEqual([{ requestId: 'p', refused: 'NOT_FOUND' }])
    await flush(1)
    expect(plane()).toBe('off')
  })

  it('a hub that offers it and has no route now is restarting: that is a failure', async () => {
    mint.mockRejectedValue(NO_ROUTE)
    learnLivePlane(async () => 'offered')
    await flush()
    open()
    await flush()
    expect(sent).toEqual([{ requestId: 'p', refused: 'restarting' }])
    expect(plane()).toBe('offered')
  })
})
