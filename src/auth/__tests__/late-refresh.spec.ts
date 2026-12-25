/**
 * A refresh whose answer comes after the limit (planning#1317): the hub has rotated the token by then, so the answer is
 * the only copy of the new one. Nobody waits for it any more, and it is still kept.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FetchLike } from '../hub-auth-wire.js'
import { createSessionRenewer } from '../session-renewer.js'

vi.mock('../../lib/logger.js', () => ({ log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

const SEC = 1_000
const pair = (n: number) => ({ result: { data: { json: { token: `access-${n}`, refreshToken: `csr_${n}` } } } })

interface Asked {
  readonly presented: string
  readonly signal: AbortSignal | null | undefined
  readonly headers: () => void
  readonly body: (body: unknown) => void
}

function phone(disk: () => Promise<void> = async () => undefined) {
  const stored = { token: 'access-1', refresh: 'csr_1' }
  const asked: Asked[] = []
  const fetchFn: FetchLike = (_url, init) =>
    new Promise((resolve) => {
      let body: (value: unknown) => void = () => undefined
      const json = new Promise<unknown>((give) => (body = give))
      const { json: input } = JSON.parse(String(init?.body))
      asked.push({ presented: input.refreshToken, signal: init?.signal, headers: () => resolve(Object.assign(new Response(null, { status: 200 }), { json: () => json })), body })
    })
  const renewer = createSessionRenewer({
    vault: {
      getRefreshToken: async () => stored.refresh,
      setSession: async (_id, write) => {
        await disk()
        stored.token = write.token
        if (write.refresh.kind === 'replace') stored.refresh = write.refresh.token
      },
    },
  })
  const renew = () => renewer.renew('a', { serverUrl: 'https://hub.test', currentToken: stored.token, client: null, fetchFn })
  return { stored, asked, renewer, renew }
}
const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('a refresh answered after its limit', () => {
  it('headers at 19 s, body at 21 s: the caller is let go at 20 s, and the new pair is stored', async () => {
    const { stored, asked, renew } = phone()
    const outcome = renew()
    await vi.advanceTimersByTimeAsync(19 * SEC)
    asked[0]?.headers()
    await vi.advanceTimersByTimeAsync(SEC)
    expect((await outcome).status).toBe('failed')
    expect(asked[0]?.signal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(SEC)
    asked[0]?.body(pair(2))
    await settle()
    expect(stored).toEqual({ token: 'access-2', refresh: 'csr_2' })
  })

  it('after a sign-out it is not stored', async () => {
    const { stored, asked, renewer, renew } = phone()
    void renew()
    await vi.advanceTimersByTimeAsync(20 * SEC)
    await renewer.forget('a')
    asked[0]?.headers()
    asked[0]?.body(pair(2))
    await settle()
    expect(stored.refresh).toBe('csr_1')
  })

  it('not over a refresh token that was replaced meanwhile', async () => {
    const { stored, asked, renew } = phone()
    void renew()
    await vi.advanceTimersByTimeAsync(20 * SEC)
    stored.refresh = 'csr_other'
    asked[0]?.headers()
    asked[0]?.body(pair(2))
    await settle()
    expect(stored.refresh).toBe('csr_other')
  })

  it('the next refresh ends the one nobody waits for: two under way could rotate each other out', async () => {
    const { stored, asked, renew } = phone()
    void renew()
    await vi.advanceTimersByTimeAsync(20 * SEC)
    const next = renew()
    await settle()
    expect(asked.map((call) => call.presented)).toEqual(['csr_1', 'csr_1'])
    expect(asked[0]?.signal?.aborted).toBe(true)
    asked[0]?.headers()
    asked[0]?.body(pair(2))
    await settle()
    expect(stored.refresh).toBe('csr_1')
    asked[1]?.headers()
    asked[1]?.body(pair(3))
    expect((await next).status).toBe('renewed')
    expect(stored.refresh).toBe('csr_3')
  })

  it('a refresh that starts while a late pair is being stored presents the new one', async () => {
    let stored: () => void = () => undefined
    const { asked, renew } = phone(() => new Promise((resolve) => (stored = resolve)))
    void renew()
    await vi.advanceTimersByTimeAsync(20 * SEC)
    asked[0]?.headers()
    asked[0]?.body(pair(2))
    await settle()
    void renew()
    await settle()
    expect(asked).toHaveLength(1)
    stored()
    await settle()
    expect(asked[1]?.presented).toBe('csr_2')
  })

  it('a process that was asleep over the limit hears the answer that came meanwhile before it gives up', async () => {
    const { stored, asked, renew } = phone()
    const outcome = renew()
    await vi.advanceTimersByTimeAsync(SEC)
    // Asleep for ten minutes: the overdue timer fires first, the answer right behind it.
    vi.setSystemTime(Date.now() + 600 * SEC)
    await vi.advanceTimersByTimeAsync(19 * SEC)
    asked[0]?.headers()
    asked[0]?.body(pair(2))
    expect((await outcome).status).toBe('renewed')
    expect(stored.refresh).toBe('csr_2')
  })
})
