/**
 * The hub client of a server that is not the active one (planning#1118): the call goes to THAT server's address with
 * THAT server's bearer, tries the next candidate only when one does not answer, and throws what the app reads.
 */
import { describe, expect, it } from 'vitest'

import { createWireClient, HubUnreachableError, type WireSession } from '../wire-client.js'
import type { FetchLike } from '../../auth/hub-auth-wire.js'

interface Seen {
  readonly url: string
  readonly authorization: string | undefined
  readonly body: string | undefined
}

function fakeFetch(answer: (url: string) => Response | Error, seen: Seen[]): FetchLike {
  return async (url, init) => {
    const headers = (init?.headers ?? {}) as Record<string, string>
    seen.push({ url, authorization: headers.authorization ?? headers.Authorization, body: typeof init?.body === 'string' ? init.body : undefined })
    const out = answer(url)
    if (out instanceof Error) throw out
    return out
  }
}

const ok = (data: unknown): Response => new Response(JSON.stringify({ result: { data: { json: data } } }), { status: 200 })
const SESSION: WireSession = { token: 'tok-B', candidates: ['http://hub-b.test:8080', 'http://hub-b-alt.test:8080'] }

interface Client {
  readonly auth: {
    readonly me: { query: () => Promise<unknown> }
    readonly revoke: { mutate: (input: { id: string }) => Promise<unknown> }
  }
}

describe('the wire client', () => {
  it('a query goes to the first candidate of THIS server, with its bearer', async () => {
    const seen: Seen[] = []
    const client = createWireClient<Client>({ session: async () => SESSION, fetchFn: fakeFetch(() => ok({ id: 'u1' }), seen) })
    expect(await client.auth.me.query()).toEqual({ id: 'u1' })
    expect(seen).toHaveLength(1)
    expect(seen[0]?.url).toContain('http://hub-b.test:8080')
    expect(seen[0]?.url).toContain('auth.me')
    expect(seen[0]?.authorization).toBe('Bearer tok-B')
  })

  it('a mutation posts its input to the same server', async () => {
    const seen: Seen[] = []
    const client = createWireClient<Client>({ session: async () => SESSION, fetchFn: fakeFetch(() => ok({ success: true }), seen) })
    await client.auth.revoke.mutate({ id: 'x' })
    expect(seen[0]?.url).toContain('http://hub-b.test:8080')
    expect(seen[0]?.body).toContain('"x"')
  })

  it('moves to the next candidate only when one does not answer', async () => {
    const seen: Seen[] = []
    const client = createWireClient<Client>({
      session: async () => SESSION,
      fetchFn: fakeFetch((url) => (url.includes('hub-b.test') ? new Error('network down') : ok('alt')), seen),
    })
    expect(await client.auth.me.query()).toBe('alt')
    expect(seen.map((s) => new URL(s.url).host)).toEqual(['hub-b.test:8080', 'hub-b-alt.test:8080'])
  })

  it('a hub that ANSWERS an error is not retried on another address, and carries the tRPC code', async () => {
    const seen: Seen[] = []
    const client = createWireClient<Client>({
      session: async () => SESSION,
      fetchFn: fakeFetch(() => new Response('{}', { status: 403 }), seen),
    })
    await expect(client.auth.me.query()).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } })
    expect(seen).toHaveLength(1)
  })

  it('401 reads as UNAUTHORIZED; no session at all too', async () => {
    const unauthorized = createWireClient<Client>({ session: async () => SESSION, fetchFn: fakeFetch(() => new Response('{}', { status: 401 }), []) })
    await expect(unauthorized.auth.me.query()).rejects.toMatchObject({ data: { code: 'UNAUTHORIZED' } })
    const none = createWireClient<Client>({ session: async () => null, fetchFn: fakeFetch(() => ok(1), []) })
    await expect(none.auth.me.query()).rejects.toMatchObject({ data: { code: 'UNAUTHORIZED' } })
  })

  it('no candidate answering is a HubUnreachableError, not a hang', async () => {
    const client = createWireClient<Client>({ session: async () => SESSION, fetchFn: fakeFetch(() => new Error('down'), []) })
    await expect(client.auth.me.query()).rejects.toBeInstanceOf(HubUnreachableError)
  })
})
