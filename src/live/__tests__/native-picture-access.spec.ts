/** planning#1794 — the ticket and the channel answer the app hands its own live picture, and what is refused. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useLivePlaneStore } from '../../connection/live-plane/live-plane.js'
import { handPictureChannel, handPictureTicket } from '../native-picture-access.js'

vi.mock('../../lib/logger.js', () => ({ log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } }))

type Hub = NonNullable<Parameters<typeof handPictureTicket>[2]>

const handed: unknown[] = []
const view = {
  handTicket: async (id: number, ticket: string | null) => void handed.push(['ticket', id, ticket]),
  handChannelAnswer: async (id: number, answer: string | null) => void handed.push(['answer', id, answer]),
}

const refusal = (code: string) => Object.assign(new Error('no'), { data: { code } })

/** A hub that mints and answers; each answer is released by the test where it wants the order. */
function hub(
  mint: () => Promise<{ ticket: string }>,
  open: () => Promise<{ answer: string }> = async () => ({ answer: 'answer' }),
): Hub {
  const auth = { mintSocketTicket: { mutate: mint }, openMediaChannel: { mutate: open } }
  return Object.create(null, { trpcClient: { value: { auth } } })
}

beforeEach(() => {
  handed.length = 0
  useLivePlaneStore.setState({ plane: 'offered' })
})

describe('a ticket', () => {
  it('is handed to the dial that asked', async () => {
    await expect(handPictureTicket(4, 'open', hub(async () => ({ ticket: 't' })), view)).resolves.toBeNull()
    expect(handed).toEqual([['ticket', 4, 't']])
  })

  it('that is refused is none, with the hub’s word', async () => {
    const refusing = hub(async () => Promise.reject(refusal('FORBIDDEN')))
    await expect(handPictureTicket(4, 'open', refusing, view)).resolves.toBe('FORBIDDEN')
    expect(handed).toEqual([['ticket', 4, null]])
  })

  it('without a hub is none', async () => {
    await expect(handPictureTicket(4, 'open', null, view)).resolves.toBe('no-hub')
    expect(handed).toEqual([['ticket', 4, null]])
  })

  it('of an older dial that answers late is handed under its own number', async () => {
    const releases: ((ticket: string) => void)[] = []
    const slow = hub(() => new Promise((resolve) => releases.push((ticket) => resolve({ ticket }))))
    const first = handPictureTicket(1, 'open', slow, view)
    const second = handPictureTicket(2, 'reconnect', slow, view)
    await vi.waitFor(() => expect(releases).toHaveLength(2))
    releases[1]?.('new')
    await second
    releases[0]?.('old')
    await first
    expect(handed).toEqual([['ticket', 2, 'new'], ['ticket', 1, 'old']])
  })
})

describe('an answer to an offer', () => {
  it('is the hub’s, for a ticket of its own', async () => {
    await expect(handPictureChannel(7, 'offer', 'open', hub(async () => ({ ticket: 't' })), view)).resolves.toBeNull()
    expect(handed).toEqual([['answer', 7, 'answer']])
  })

  it('is none without a ticket, and no offer leaves the app', async () => {
    const open = vi.fn(async () => ({ answer: 'answer' }))
    const refusing = hub(async () => Promise.reject(refusal('UNAUTHORIZED')), open)
    await expect(handPictureChannel(7, 'offer', 'open', refusing, view)).resolves.toBe('UNAUTHORIZED')
    expect(handed).toEqual([['answer', 7, null]])
    expect(open).not.toHaveBeenCalled()
  })

  it('is none where the hub gives none, with its word', async () => {
    const refusing = hub(async () => ({ ticket: 't' }), async () => Promise.reject(refusal('NOT_FOUND')))
    const refused = await handPictureChannel(7, 'offer', 'open', refusing, view)
    expect(refused).not.toBeNull()
    expect(handed).toEqual([['answer', 7, null]])
  })
})
