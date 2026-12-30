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
  askLivePlaneAgain,
  forgetLivePlane,
  learnLivePlane,
  LIVE_PLANE_ASK_MAX_MS,
  LIVE_PLANE_WAIT_MS,
  type LivePlane,
  useLivePlaneStore,
} from '../../connection/live-plane/live-plane.js'
import type { TicketAnswer, TicketRequestReason } from '../page-ticket.js'
import { useLivePlaneQuestion } from '../../connection/live-plane/use-live-plane-question.js'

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
    ['404 with nothing, a hub of before', response(404), 'missing'],
    ['404 with a page, a hub of before', response(404, '<!doctype html>'), 'missing'],
    ['404 with another reason', response(404, '{"reason":"other"}'), 'unknown'],
    ['the admin page, a hub without the route', response(200, '<!doctype html>'), 'missing'],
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

describe('what is remembered of a hub', () => {
  const settle = (ms = 0): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
  /** The hub answers these, one after the other, and then the last one for ever. */
  const answering = (...answers: readonly LivePlane[]) => {
    let asked = 0
    return vi.fn(async (): Promise<LivePlane> => answers[Math.min(asked++, answers.length - 1)] ?? 'unknown')
  }

  it('a hub that offered it and does not say so now is starting: it is asked again, ever more slowly', async () => {
    learnLivePlane(async () => 'offered')
    await settle()
    // The app is connected again before the hub has all of its routes.
    const ask = answering('unknown')
    learnLivePlane(ask)
    await settle()
    expect(plane()).toBe('offered')
    await settle(31_000)
    // At once, and after 1, 2, 4, 8 and 16 seconds.
    expect(ask).toHaveBeenCalledTimes(6)
    // Nobody needs it: it is not asked for ever.
    await settle(600_000)
    expect(ask).toHaveBeenCalledTimes(7)
    expect(plane()).toBe('offered')
  })

  it('a hub that was still starting when the app connected is known as soon as it says so', async () => {
    const ask = answering('unknown', 'unknown', 'offered')
    learnLivePlane(ask)
    await settle()
    expect(plane()).toBe('unknown')
    await settle(3_000)
    expect(plane()).toBe('offered')
    await settle(600_000)
    expect(ask).toHaveBeenCalledTimes(3)
  })

  it('one that answers for most of a minute and never has it is older', async () => {
    const ask = answering('missing')
    learnLivePlane(ask)
    await settle(44_000)
    // Until then it can be one that is starting.
    expect(plane()).toBe('unknown')
    await settle(10_000)
    expect(plane()).toBe('missing')
    expect(ask).toHaveBeenCalledTimes(7)
    // It is asked by the views only from here on, and an update is seen.
    await settle(600_000)
    expect(ask).toHaveBeenCalledTimes(7)
    learnLivePlane(answering('missing', 'offered'))
    await settle()
    expect(plane()).toBe('missing')
    await settle(60_000)
    expect(await askLivePlaneAgain()).toBe('offered')
  })

  it.each<[string, readonly LivePlane[]]>([
    ['one that was silent in between', ['missing', 'missing', 'missing', 'missing', 'missing', 'unknown', 'missing']],
    ['one that had it before', ['offered', 'missing']],
  ])('%s is not', async (_name, answers) => {
    learnLivePlane(answering(...answers))
    await settle(60_000)
    for (let n = 0; n < 2; n++) {
      void askLivePlaneAgain()
      await settle(20_000)
    }
    expect(plane()).not.toBe('missing')
  })

  it('one that is switched off is believed at once, and asked again only by a view that needs it', async () => {
    const ask = answering('off', 'offered')
    learnLivePlane(ask)
    await settle(600_000)
    expect(plane()).toBe('off')
    expect(ask).toHaveBeenCalledTimes(1)
    expect(await askLivePlaneAgain()).toBe('offered')
    expect(plane()).toBe('offered')
  })

  it('all views share one question, and one pace', async () => {
    const ask = vi.fn((): Promise<LivePlane> => new Promise((resolve) => setTimeout(() => resolve('off'), 50)))
    learnLivePlane(ask)
    await settle(2_000)
    const views = [askLivePlaneAgain(), askLivePlaneAgain(), askLivePlaneAgain()]
    await settle(50)
    expect(await Promise.all(views)).toEqual(['off', 'off', 'off'])
    expect(ask).toHaveBeenCalledTimes(2)
    // Too soon: what it said is what it says.
    expect(await askLivePlaneAgain()).toBe('off')
    expect(ask).toHaveBeenCalledTimes(2)
    for (let second = 0; second < 600; second++) {
      void askLivePlaneAgain()
      await settle(1_000)
    }
    expect(ask.mock.calls.length).toBeLessThan(40)
  })

  it('without a connection nobody is asked', async () => {
    const ask = answering('unknown')
    learnLivePlane(ask)()
    await settle(60_000)
    expect(await askLivePlaneAgain()).toBe('unknown')
    expect(ask).toHaveBeenCalledTimes(1)
  })
})

describe('a ticket for a view', () => {
  const mint = vi.fn(async (): Promise<unknown> => ({ ticket: 'the-ticket' }))
  type Hub = Parameters<typeof answerTicketRequest>[1]
  const hub: Hub = Object.create(null, { trpcClient: { value: { auth: { mintSocketTicket: { mutate: mint } } } } })
  const NO_ROUTE = { data: { code: 'NOT_FOUND' } }
  const TICKET: TicketAnswer = { requestId: 'p', ticket: 'the-ticket' }
  const flush = (ms = 0): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
  const asked = async (reason: TicketRequestReason = 'open'): Promise<TicketAnswer | undefined> => {
    const sent: TicketAnswer[] = []
    void answerTicketRequest({ type: 'ticketRequest', requestId: 'p', reason }, hub, (answer) => sent.push(answer))
    await flush()
    return sent[0]
  }
  const refused = (word: string): TicketAnswer => ({ requestId: 'p', refused: word })
  beforeEach(() => {
    mint.mockReset().mockResolvedValue({ ticket: 'the-ticket' })
    vi.spyOn(log, 'warn').mockImplementation(() => undefined)
  })

  it('costs no question to a hub that offers it', async () => {
    const ask = vi.fn(async (): Promise<LivePlane> => 'offered')
    learnLivePlane(ask)
    await flush(5_000)
    expect(await asked()).toEqual(TICKET)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('after a refused connection the hub is asked: switched off since, it says so', async () => {
    let says: LivePlane = 'offered'
    learnLivePlane(async () => says)
    await flush(5_000)
    says = 'off'
    // The hub gives tickets all the same, and refuses only the socket.
    expect(await asked()).toEqual(TICKET)
    expect(await asked('reconnect')).toEqual(refused('switched-off'))
    expect(plane()).toBe('off')
    // Known by now, so also a connection that did not fail before is not tried in vain.
    expect(await asked('open')).toEqual(refused('switched-off'))
  })

  it('switched on again: the view that is open gets its ticket by itself', async () => {
    let says: LivePlane = 'off'
    learnLivePlane(async () => says)
    await flush()
    says = 'offered'
    await flush(30_000)
    expect(await asked('reconnect')).toEqual(TICKET)
    expect(plane()).toBe('offered')
  })

  it('a hub that is restarting has no route yet: that is never the last word', async () => {
    let says: LivePlane = 'offered'
    learnLivePlane(async () => says)
    await flush()
    says = 'unknown'
    mint.mockRejectedValue(NO_ROUTE)
    learnLivePlane(async () => says)
    await flush()
    for (let n = 0; n < 5; n++) {
      expect(await asked('reconnect')).toEqual(refused('restarting'))
      await flush(10_000)
    }
    expect(plane()).toBe('offered')
    says = 'offered'
    mint.mockResolvedValue({ ticket: 'the-ticket' })
    expect(await asked('reconnect')).toEqual(TICKET)
  })

  it('a hub that was off and restarts is not said to be off', async () => {
    let says: LivePlane = 'off'
    learnLivePlane(async () => says)
    await flush()
    says = 'unknown'
    mint.mockRejectedValue(NO_ROUTE)
    await flush(5_000)
    expect(await asked('reconnect')).toEqual(refused('restarting'))
  })

  it('a view that opens before the hub said anything has it asked, and learns that it is switched off', async () => {
    learnLivePlane(() => new Promise((resolve) => setTimeout(() => resolve('off'), 300)))
    const sent: TicketAnswer[] = []
    void answerTicketRequest({ type: 'ticketRequest', requestId: 'p', reason: 'open' }, hub, (answer) => sent.push(answer))
    await flush(299)
    expect(sent).toEqual([])
    await flush(1)
    expect(sent).toEqual([refused('switched-off')])
  })

  it('a hub without the live connection is said to be old, and not for ever to be restarting', async () => {
    let says: LivePlane = 'missing'
    learnLivePlane(async () => says)
    mint.mockRejectedValue(NO_ROUTE)
    await flush(1_000)
    expect(await asked()).toEqual(refused('restarting'))
    await flush(60_000)
    expect(await asked()).toEqual(refused('old-hub'))
    // Updated since.
    says = 'offered'
    mint.mockResolvedValue({ ticket: 'the-ticket' })
    await flush(30_000)
    expect(await asked()).toEqual(TICKET)
  })

  it('does not wait long for the hub’s word', async () => {
    let isSilent = false
    learnLivePlane(() => (isSilent ? new Promise(() => undefined) : Promise.resolve('offered')))
    await flush(5_000)
    isSilent = true
    const sent: TicketAnswer[] = []
    void answerTicketRequest({ type: 'ticketRequest', requestId: 'p', reason: 'reconnect' }, hub, (answer) => sent.push(answer))
    await flush(LIVE_PLANE_WAIT_MS - 1)
    expect(sent).toEqual([])
    await flush(1)
    expect(sent).toEqual([TICKET])
  })
})
