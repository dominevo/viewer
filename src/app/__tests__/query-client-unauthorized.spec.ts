import { afterEach, describe, expect, it, vi } from 'vitest'
import { TRPCClientError } from '@trpc/client'
import { createQueryClient, setUnauthorizedHandler } from '../query-client.js'

/** A hub (or the proxy in front of it) answers a stale stored token HTTP 401 with a non-tRPC body. */
function envelopeless(status: number): Error {
  return new TRPCClientError('Unexpected token < in JSON', { meta: { response: new Response('<html>', { status }) } })
}

async function failQuery(error: Error): Promise<void> {
  const client = createQueryClient()
  await client.fetchQuery({ queryKey: ['v2', 'probe'], queryFn: () => Promise.reject(error), retry: false }).catch(() => undefined)
}

describe('a call the hub answers HTTP 401 reaches the renewal path', () => {
  afterEach(() => setUnauthorizedHandler(null))

  it('a 401 without a tRPC envelope signals unauthorized (a stale restored token ends on login)', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    await failQuery(envelopeless(401))
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('a 502 without an envelope does not', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    await failQuery(envelopeless(502))
    expect(handler).not.toHaveBeenCalled()
  })
})
