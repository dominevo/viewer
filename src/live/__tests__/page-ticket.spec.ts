/** One question per connection, answered in every case, and the ticket in no log (planning#1368). */
import { MEDIA_SOCKET_ROUTE } from '@dominevo/types/media-protocol'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { log } from '../../lib/logger.js'
import { answerTicketRequest } from '../answer-ticket-request.js'
import { forgetLivePlane } from '../../connection/live-plane/live-plane.js'
import { coerceTicketAnswer, coerceTicketRequest, parseTicketRequest, ticketAnswerScript, type TicketAnswer } from '../page-ticket.js'

const ASKED = { type: 'ticketRequest', requestId: 'p-1', reason: 'open' } as const
const TICKET = 'the-secret-ticket'

const mint = vi.fn()
type Hub = Parameters<typeof answerTicketRequest>[1]
/** Only the one call the host makes. */
const hub: Hub = Object.create(null, { trpcClient: { value: { auth: { mintSocketTicket: { mutate: mint } } } } })

afterEach(() => {
  forgetLivePlane()
  vi.restoreAllMocks()
})

const answered = async (system: Hub): Promise<readonly TicketAnswer[]> => {
  const sent: TicketAnswer[] = []
  await answerTicketRequest(ASKED, system, (answer) => sent.push(answer))
  return sent
}

describe('the question', () => {
  it('is read in both forms, and nothing else is', () => {
    expect(parseTicketRequest(JSON.stringify(ASKED))).toEqual(ASKED)
    expect(coerceTicketRequest({ ...ASKED, more: 1 })).toEqual(ASKED)
    expect(coerceTicketRequest({ ...ASKED, reason: 'because' })).toBeNull()
    expect(coerceTicketRequest({ ...ASKED, requestId: '' })).toBeNull()
    expect(parseTicketRequest('{"type":"state","state":"playing"}')).toBeNull()
    expect(parseTicketRequest('"ticketRequest" but no JSON')).toBeNull()
  })
})

describe('the answer', () => {
  it('is one ticket for the live socket of this hub', async () => {
    mint.mockResolvedValueOnce({ ticket: TICKET, expiresAt: 1 })
    expect(await answered(hub)).toEqual([{ requestId: 'p-1', ticket: TICKET }])
    expect(mint).toHaveBeenLastCalledWith(MEDIA_SOCKET_ROUTE)
  })

  it('is a refusal, at once, when there is no hub or the hub says no', async () => {
    expect(await answered(null)).toEqual([{ requestId: 'p-1', refused: 'no-hub' }])
    mint.mockRejectedValueOnce(new Error('wss://192.0.2.1 said no'))
    expect(await answered(hub)).toEqual([{ requestId: 'p-1', refused: 'failed' }])
    mint.mockRejectedValueOnce(Object.assign(new Error('wss://192.0.2.1 said no'), { data: { code: 'FORBIDDEN' } }))
    expect(await answered(hub)).toEqual([{ requestId: 'p-1', refused: 'FORBIDDEN' }])
  })

  it('leaves no ticket in the log', async () => {
    const levels = (['debug', 'info', 'warn', 'error'] as const).map((level) => vi.spyOn(log, level))
    mint.mockResolvedValueOnce({ ticket: TICKET, expiresAt: 1 })
    await answered(hub)
    await answered(null)
    expect(levels.flatMap((spy) => spy.mock.calls)).toHaveLength(1)
    expect(JSON.stringify(levels.flatMap((spy) => spy.mock.calls))).not.toContain(TICKET)
  })

  it('reaches the page object as it is, whatever is in it', () => {
    const answer = { requestId: 'p-1', ticket: `a"); alert('x` }
    const ticketAnswer = vi.fn()
    new Function('window', ticketAnswerScript(answer))({ __dominevoEmbedPage: { ticketAnswer } })
    expect(ticketAnswer).toHaveBeenCalledWith(answer)
    expect(() => new Function('window', ticketAnswerScript(answer))({})).not.toThrow()
  })

  it('is read in the page: a ticket, or a refusal', () => {
    expect(coerceTicketAnswer({ requestId: 'p-1', ticket: TICKET })).toEqual({ requestId: 'p-1', ticket: TICKET })
    expect(coerceTicketAnswer({ requestId: 'p-1', ticket: '' })).toEqual({ requestId: 'p-1', refused: 'unreadable' })
    expect(coerceTicketAnswer({ ticket: TICKET })).toBeNull()
  })
})
