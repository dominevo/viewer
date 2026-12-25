/**
 * A refresh whose answer comes after the limit (planning#1317): the hub has rotated the token by then, so the answer is
 * the only copy of the new one. Nobody waits for it any more, and it is still kept.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FetchLike } from '../hub-auth-wire.js'
import { createSessionRenewer, type SessionRenewerDeps } from '../session-renewer.js'

const lines = vi.hoisted((): unknown[] => [])
vi.mock('../../lib/logger.js', () => {
  const line = (...a: unknown[]): void => void lines.push(a)
  return { log: { debug: line, info: line, warn: line, error: line } }
})

const SEC = 1_000
const pair = (n: number) => ({ result: { data: { json: { token: `access-${n}`, refreshToken: `csr_${n}` } } } })

interface Asked {
  readonly presented: string
  readonly signal: AbortSignal | null | undefined
  readonly headers: () => void
  readonly body: (body: unknown) => void
}

function phone(disk: () => Promise<void> = async () => undefined, browser: Pick<SessionRenewerDeps, 'crossTab' | 'withLock'> = {}) {
  const stored: { token: string; refresh: string | null } = { token: 'access-1', refresh: 'csr_1' }
  /** How the keychain is read; by default at once. */
  const reads = { next: async (): Promise<string | null> => stored.refresh }
  const asked: Asked[] = []
  const fetchFn: FetchLike = (_url, init) =>
    new Promise((resolve) => {
      let body: (value: unknown) => void = () => undefined
      const json = new Promise<unknown>((give) => (body = give))
      const { json: input } = JSON.parse(String(init?.body))
      asked.push({ presented: input.refreshToken, signal: init?.signal, headers: () => resolve(Object.assign(new Response(null, { status: 200 }), { json: () => json })), body })
    })
  const renewer = createSessionRenewer({
    ...browser,
    vault: {
      getRefreshToken: () => reads.next(),
      setSession: async (_id, write) => {
        await disk()
        stored.token = write.token
        if (write.refresh.kind === 'replace') stored.refresh = write.refresh.token
      },
    },
  })
  const renew = () => renewer.renew('a', { serverUrl: 'https://hub.test', currentToken: stored.token, client: null, fetchFn })
  return { stored, asked, reads, renewer, renew }
}
const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  lines.length = 0
  vi.useFakeTimers()
})
afterEach(() => void vi.useRealTimers())

/** One lock for one tab: nobody to wait for. */
const BROWSER: Pick<SessionRenewerDeps, 'crossTab' | 'withLock'> = { crossTab: true, withLock: (_name, fn) => fn() }

/** Renewed, and the store refused the new pair: it is only in memory, and the store takes writes again. */
async function onlyInMemory(browser?: Pick<SessionRenewerDeps, 'crossTab' | 'withLock'>) {
  const store = { full: true }
  const p = phone(async () => {
    if (store.full) throw new Error('full')
  }, browser)
  const first = p.renew()
  await settle()
  p.asked[0]?.headers()
  p.asked[0]?.body(pair(2))
  expect((await first).status).toBe('renewed')
  expect(p.stored.refresh).toBe('csr_1')
  store.full = false
  return p
}

describe('a pair that is only in memory, at the next refresh', () => {
  it.each([
    ['signed out', null],
    ['stored another session', 'csr_other'],
  ])('another tab %s: it is not written over that, with a hub that does not answer', async (_name, refresh) => {
    const { stored, asked, renew } = await onlyInMemory(BROWSER)
    stored.refresh = refresh
    void renew()
    await settle()
    expect(asked).toHaveLength(2)
    expect(stored).toEqual({ token: 'access-1', refresh })
  })

  it('the person signs out while the store is read for it: it is not stored, and nothing is sent', async () => {
    const { stored, asked, reads, renewer, renew } = await onlyInMemory()
    let read: () => void = () => undefined
    const slow = new Promise<void>((resolve) => (read = resolve))
    reads.next = async () => {
      await slow
      return stored.refresh
    }
    const next = renew()
    await settle()
    await renewer.forget('a')
    stored.refresh = null
    read()
    expect((await next).status).toBe('superseded')
    expect(stored).toEqual({ token: 'access-1', refresh: null })
    expect(asked).toHaveLength(1)
  })
})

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

  it('an older answer that comes after a newer one is not stored over it: a hub without retry keys rotated twice', async () => {
    const { stored, asked, renew } = phone()
    void renew()
    await vi.advanceTimersByTimeAsync(20 * SEC)
    const next = renew()
    await settle()
    asked[1]?.headers()
    asked[1]?.body(pair(3))
    await next
    asked[0]?.headers()
    asked[0]?.body(pair(2))
    await settle()
    expect(stored).toEqual({ token: 'access-3', refresh: 'csr_3' })
  })

  it('the keychain cannot be read when it arrives: it is kept', async () => {
    const { stored, asked, reads, renew } = phone()
    void renew()
    await vi.advanceTimersByTimeAsync(20 * SEC)
    reads.next = async () => null
    asked[0]?.headers()
    asked[0]?.body(pair(2))
    await settle()
    expect(stored.refresh).toBe('csr_2')
  })

  it('a refresh that starts while the keychain is read for a late pair waits for it, and presents the new token', async () => {
    const { stored, asked, reads, renew } = phone()
    void renew()
    await vi.advanceTimersByTimeAsync(20 * SEC)
    let read: () => void = () => undefined
    const slow = new Promise<void>((resolve) => (read = resolve))
    reads.next = async () => {
      await slow
      return stored.refresh
    }
    asked[0]?.headers()
    asked[0]?.body(pair(2))
    await settle()
    void renew()
    await settle()
    read()
    await settle()
    expect(asked.map((call) => call.presented)).toEqual(['csr_1', 'csr_2'])
    expect(stored.refresh).toBe('csr_2')
  })

  it.each([
    ['the person signed out', async (p: ReturnType<typeof phone>) => p.renewer.forget('a')],
    ['another token is stored', async (p: ReturnType<typeof phone>) => void (p.stored.refresh = 'csr_other')],
  ])('%s: that it was dropped is logged, without a token', async (_name, change) => {
    const p = phone()
    void p.renew()
    await vi.advanceTimersByTimeAsync(20 * SEC)
    await change(p)
    p.asked[0]?.headers()
    p.asked[0]?.body(pair(2))
    await settle()
    const said = JSON.stringify(lines)
    expect(said).toContain('dropped')
    expect(said).not.toMatch(/csr_|access-/)
  })

  it('in a browser the next refresh holds the lock the late pair waits for: it stores that pair itself', async () => {
    let turn: Promise<unknown> = Promise.resolve()
    const p = phone(undefined, {
      crossTab: true,
      withLock: (_name, fn) => {
        const mine = turn.then(fn)
        turn = mine.catch(() => undefined)
        return mine
      },
    })
    void p.renew()
    await vi.advanceTimersByTimeAsync(20 * SEC)
    // Another tab has the lock; the next refresh asks for it before the late pair does.
    let release: () => void = () => undefined
    turn = new Promise<void>((resolve) => (release = resolve))
    const next = p.renew()
    await settle()
    p.asked[0]?.headers()
    p.asked[0]?.body(pair(2))
    await settle()
    release()
    await settle()
    expect(p.asked.map((call) => call.presented)).toEqual(['csr_1', 'csr_2'])
    p.asked[1]?.headers()
    p.asked[1]?.body(pair(3))
    expect((await next).status).toBe('renewed')
    expect(p.stored.refresh).toBe('csr_3')
  })

  it('in a browser, where another tab signed out meanwhile: it is not stored', async () => {
    const { stored, asked, renew } = phone(undefined, BROWSER)
    void renew()
    await vi.advanceTimersByTimeAsync(20 * SEC)
    stored.refresh = null
    asked[0]?.headers()
    asked[0]?.body(pair(2))
    await settle()
    expect(stored).toEqual({ token: 'access-1', refresh: null })
    expect(JSON.stringify(lines)).toContain('dropped')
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
