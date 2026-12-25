/** The time limit and the stop of one raw call cover the whole exchange, body included (planning#1317). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { postTrpcMutation, type FetchLike } from '../hub-auth-wire.js'

const never = new Promise<never>(() => undefined)
const headersOnly = (status: number): Response => Object.assign(new Response(null, { status }), { json: () => never })
const call = (fetchFn: FetchLike, extra: object = {}) => postTrpcMutation({ baseUrl: 'https://hub.test', procedure: 'a.b', input: {}, fetchFn, ...extra })

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('the limit of one raw call', () => {
  it.each([200, 401, 403, 500])('a %i answer whose body never ends stops at the limit', async (status) => {
    const settled = vi.fn()
    void call(async () => headersOnly(status), { timeoutMs: 5_000 }).then(settled)
    await vi.advanceTimersByTimeAsync(4_999)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }))
  })

  it('a fetch that ignores its abort signal is left at the limit, and told to stop', async () => {
    let signal: AbortSignal | null | undefined
    const settled = vi.fn()
    void call((_url, init) => ((signal = init?.signal), never), { timeoutMs: 5_000 }).then(settled)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(settled).toHaveBeenCalledTimes(1)
    expect(signal?.aborted).toBe(true)
  })

  it('an answer in time leaves no timer behind', async () => {
    const outcome = await call(async () => new Response(JSON.stringify({ result: { data: { json: 1 } } })), { timeoutMs: 5_000 })
    expect(outcome).toEqual({ status: 'ok', data: 1 })
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('a caller that stops the call', () => {
  it('ends it at once, and an answer that arrives later changes nothing', async () => {
    const stop = new AbortController()
    let answer: (response: Response) => void = () => undefined
    const outcome = call(() => new Promise((resolve) => (answer = resolve)), { signal: stop.signal })
    stop.abort()
    answer(new Response(JSON.stringify({ result: { data: { json: 1 } } })))
    expect(await outcome).toMatchObject({ status: 'error' })
  })

  it('sends nothing when it was stopped before', async () => {
    const stop = new AbortController()
    stop.abort()
    const fetchFn = vi.fn<FetchLike>(() => never)
    expect(await call(fetchFn, { signal: stop.signal })).toMatchObject({ status: 'error' })
    expect(fetchFn).not.toHaveBeenCalled()
  })
})
