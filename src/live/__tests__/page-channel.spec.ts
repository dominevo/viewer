/** The page's offer is spent by its host: one signed-in call, answered in every case, and nothing of it in a log (planning#1368). */
import { MEDIA_CHANNEL_OFFER_MAX_CHARS, MEDIA_SOCKET_ROUTE } from '@dominevo/types/media-protocol'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { log } from '../../lib/logger.js'
import { answerChannelRequest } from '../answer-channel-request.js'
import {
  CHANNEL_OFFER_MAX_CHARS,
  channelAnswerScript,
  type ChannelAnswer,
  coerceChannelAnswer,
  coerceChannelRequest,
  parseChannelRequest,
} from '../page-channel.js'

const ASKED = { type: 'channelRequest', requestId: 'c-1', ticket: 'the-secret-ticket', offer: 'the-secret-offer' } as const
const ANSWER = 'the-secret-answer'

const open = vi.fn()
type Hub = Parameters<typeof answerChannelRequest>[1]
/** Only the one call the host makes. */
const hub: Hub = Object.create(null, { trpcClient: { value: { auth: { openMediaChannel: { mutate: open } } } } })

afterEach(() => vi.restoreAllMocks())

const answered = async (system: Hub): Promise<readonly ChannelAnswer[]> => {
  const sent: ChannelAnswer[] = []
  await answerChannelRequest(ASKED, system, (answer) => sent.push(answer))
  return sent
}
const refusal = (code: string, i18n?: string): Error =>
  Object.assign(new Error('http://192.0.2.1 said no'), { data: { code, ...(i18n === undefined ? {} : { i18n: { code: i18n } }) } })

describe('the question', () => {
  it('is read in both forms, and nothing else is', () => {
    expect(parseChannelRequest(JSON.stringify(ASKED))).toEqual(ASKED)
    expect(coerceChannelRequest({ ...ASKED, more: 1 })).toEqual(ASKED)
    for (const wrong of [{ requestId: '' }, { ticket: '' }, { offer: '' }, { ticket: 7 }, { offer: null }, { type: 'ticketRequest' }]) {
      expect(coerceChannelRequest({ ...ASKED, ...wrong })).toBeNull()
    }
    expect(parseChannelRequest('{"type":"state","state":"playing"}')).toBeNull()
    expect(parseChannelRequest('"channelRequest" but no JSON')).toBeNull()
  })

  it('is no longer than the hub reads', () => {
    expect(CHANNEL_OFFER_MAX_CHARS).toBe(MEDIA_CHANNEL_OFFER_MAX_CHARS)
    expect(coerceChannelRequest({ ...ASKED, offer: 'x'.repeat(CHANNEL_OFFER_MAX_CHARS) })).not.toBeNull()
    expect(coerceChannelRequest({ ...ASKED, offer: 'x'.repeat(CHANNEL_OFFER_MAX_CHARS + 1) })).toBeNull()
  })
})

describe('the answer', () => {
  it('is the hub’s, for the route the ticket is for', async () => {
    open.mockResolvedValueOnce({ answer: ANSWER })
    expect(await answered(hub)).toEqual([{ requestId: 'c-1', answer: ANSWER }])
    expect(open).toHaveBeenLastCalledWith({ ...MEDIA_SOCKET_ROUTE, ticket: ASKED.ticket, offer: ASKED.offer })
  })

  it.each([
    [refusal('FORBIDDEN', 'auth.media-channel-address'), 'address'],
    [refusal('FORBIDDEN', 'auth.media-channel-refused'), 'refused'],
    [refusal('TOO_MANY_REQUESTS', 'auth.media-channel-busy'), 'busy'],
    [refusal('NOT_FOUND', 'auth.media-channel-not-offered'), 'not-offered'],
    [refusal('NOT_FOUND'), 'NOT_FOUND'],
    [new Error('http://192.0.2.1 said no'), 'failed'],
  ])('is a refusal in one word, and never the hub’s sentence: %#', async (error, refused) => {
    open.mockRejectedValueOnce(error)
    expect(await answered(hub)).toEqual([{ requestId: 'c-1', refused }])
  })

  it('leaves neither the ticket, the offer nor the answer in the log', async () => {
    const levels = (['debug', 'info', 'warn', 'error'] as const).map((level) => vi.spyOn(log, level))
    open.mockResolvedValueOnce({ answer: ANSWER })
    await answered(hub)
    open.mockRejectedValueOnce(refusal('FORBIDDEN', 'auth.media-channel-address'))
    await answered(hub)
    expect(await answered(null)).toEqual([{ requestId: 'c-1', refused: 'no-hub' }])
    const written = levels.flatMap((spy) => spy.mock.calls)
    expect(written).toHaveLength(2)
    expect(JSON.stringify(written)).toContain('address')
    expect(JSON.stringify(written)).not.toMatch(/the-secret|192\.0\.2\.1/)
  })

  it('reaches the page object as it is, whatever is in it', () => {
    const answer = { requestId: 'c-1', answer: `v=0\r\n"); alert('x` }
    const channelAnswer = vi.fn()
    new Function('window', channelAnswerScript(answer))({ __dominevoEmbedPage: { channelAnswer } })
    expect(channelAnswer).toHaveBeenCalledWith(answer)
    expect(() => new Function('window', channelAnswerScript(answer))({})).not.toThrow()
  })

  it('is read in the page: an answer, or a refusal', () => {
    expect(coerceChannelAnswer({ requestId: 'c-1', answer: ANSWER })).toEqual({ requestId: 'c-1', answer: ANSWER })
    expect(coerceChannelAnswer({ requestId: 'c-1', answer: '' })).toEqual({ requestId: 'c-1', refused: 'unreadable' })
    expect(coerceChannelAnswer({ requestId: 'c-1', refused: 'busy' })).toEqual({ requestId: 'c-1', refused: 'busy' })
    expect(coerceChannelAnswer({ answer: ANSWER })).toBeNull()
  })
})
