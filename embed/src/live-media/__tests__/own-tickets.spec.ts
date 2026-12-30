/** planning#1368 — a page without a host gets its tickets itself, with the login it was opened with. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TicketRequest } from '../../../../src/live/page-ticket'
import { createOwnTickets } from '../own-tickets'

const HUB = 'https://hub.test'
const LOGIN = 'the-login'
const MINT = `${HUB}/trpc/auth.mintSocketTicket`
const PLANE = `${HUB}/addon/stream-broker/live-ws`
const asks = (reason: TicketRequest['reason'], requestId = 'ticket-1'): TicketRequest => ({ type: 'ticketRequest', requestId, reason })
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status })
const given = (): Response => json(200, { result: { data: { json: { ticket: 'one-ticket' } } } })
const refused = (status: number, code: string): Response => json(status, { error: { json: { message: 'no', data: { code } } } })

const request = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
let mint: () => Promise<Response>
let plane: () => Promise<Response>

beforeEach(() => {
  mint = async () => given()
  plane = async () => new Response(null, { status: 204 })
  request.mockReset()
  request.mockImplementation((url) => (url === MINT ? mint() : plane()))
})
afterEach(() => void vi.useRealTimers())

const tickets = () => createOwnTickets({ hubUrl: HUB, login: LOGIN, request })
async function answerTo(reason: TicketRequest['reason'], from = tickets()): Promise<unknown> {
  const reply = vi.fn()
  await from.answer(asks(reason), reply)
  return reply.mock.calls.map(([answer]) => answer)
}

describe('own tickets', () => {
  it('asks the hub for one ticket, for the live socket only, with the login of the page', async () => {
    expect(await answerTo('open')).toEqual([{ requestId: 'ticket-1', ticket: 'one-ticket' }])
    expect(request).toHaveBeenCalledTimes(1)
    const [url, init] = request.mock.calls[0] ?? []
    expect(url).toBe(MINT)
    expect(init).toMatchObject({ method: 'POST', headers: { authorization: `Bearer ${LOGIN}`, 'content-type': 'application/json' } })
    expect(JSON.parse(String(init?.body))).toEqual({ json: { addonId: 'stream-broker', prefix: 'live-ws' } })
  })

  it('asks for a new one each time', async () => {
    const own = tickets()
    await answerTo('open', own)
    await answerTo('new-address', own)
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('asks after a failure whether the hub offers the protocol at all', async () => {
    expect(await answerTo('reconnect')).toEqual([{ requestId: 'ticket-1', ticket: 'one-ticket' }])
    expect(request.mock.calls.map(([url]) => url).sort()).toEqual([PLANE, MINT].sort())
    plane = async () => json(404, { reason: 'switched-off' })
    expect(await answerTo('reconnect')).toEqual([{ requestId: 'ticket-1', refused: 'switched-off' }])
  })

  it.each([
    ['a hub that starts and has no such route', async () => refused(404, 'NOT_FOUND'), 'restarting'],
    ['a person who may not', async () => refused(403, 'FORBIDDEN'), 'FORBIDDEN'],
    ['a proxy without the hub behind it', async () => new Response('<html>', { status: 502 }), 'failed'],
    ['an answer without a ticket', async () => json(200, { result: {} }), 'failed'],
    ['no network', async () => Promise.reject(new TypeError('Failed to fetch')), 'failed'],
  ] as const)('passes on a "no", and the view is not over: %s', async (_name, answer, word) => {
    mint = answer
    const own = tickets()
    expect(await answerTo('open', own)).toEqual([{ requestId: 'ticket-1', refused: word }])
    expect(own.isOver()).toBe(false)
  })

  it('is over once the hub no longer knows the login, says it once, and asks nothing more', async () => {
    mint = async () => refused(401, 'UNAUTHORIZED')
    const own = tickets()
    const told = vi.fn()
    own.subscribe(told)
    expect(await answerTo('reconnect', own)).toEqual([{ requestId: 'ticket-1', refused: 'UNAUTHORIZED' }])
    expect(own.isOver()).toBe(true)
    expect(told).toHaveBeenCalledTimes(1)
    request.mockClear()
    expect(await answerTo('reconnect', own)).toEqual([{ requestId: 'ticket-1', refused: 'UNAUTHORIZED' }])
    expect(request).not.toHaveBeenCalled()
    expect(told).toHaveBeenCalledTimes(1)
  })

  it('gives the ticket in time to a player that waits, also when the other question has no answer', async () => {
    vi.useFakeTimers()
    request.mockImplementation((url, init) =>
      url === MINT ? mint() : new Promise((_, no) => init?.signal?.addEventListener('abort', () => no(new Error('late')))),
    )
    const answer = answerTo('reconnect')
    await vi.advanceTimersByTimeAsync(1_400)
    expect(await Promise.race([answer, Promise.resolve('late')])).toEqual([{ requestId: 'ticket-1', ticket: 'one-ticket' }])
  })

  it('does not wait for ever', async () => {
    vi.useFakeTimers()
    mint = () => new Promise(() => undefined)
    request.mockImplementation((_url, init) => new Promise((_, no) => init?.signal?.addEventListener('abort', () => no(new Error('late')))))
    const answer = answerTo('open')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await answer).toEqual([{ requestId: 'ticket-1', refused: 'failed' }])
  })
})
