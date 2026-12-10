/**
 * What the shipper does with each answer of the hub's client-log ingest
 * (planning#1110). Before this, only a thrown `fetch` requeued: a 429 or a 413
 * resolved like a success and the batch was lost without a line.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  classifyShipStatus,
  parseRetryAfterMs,
  shipBackoffMs,
  takeShipBatch,
  utf8Length,
  SHIP_BACKOFF_BASE_MS,
  SHIP_BACKOFF_CAP_MS,
  SHIP_RETRY_AFTER_CAP_MS,
} from '../log-ship-policy.js'

const SCOPE = 'ship-status-spec'
const SHIP_INTERVAL_MS = 4000

interface FakeResponseInit {
  readonly retryAfter?: string
  readonly body?: unknown
}

function response(status: number, init: FakeResponseInit = {}): unknown {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name.toLowerCase() === 'retry-after' ? (init.retryAfter ?? null) : null) },
    json: () => Promise.resolve(init.body ?? {}),
  }
}

/** The spec's own lines of the n-th POST, in order. */
function sentMessages(fetchMock: ReturnType<typeof vi.fn>, call: number): string[] {
  const init: unknown = fetchMock.mock.calls[call]?.[1]
  const body: unknown = typeof init === 'object' && init !== null ? Reflect.get(init, 'body') : undefined
  if (typeof body !== 'string') return []
  const parsed: unknown = JSON.parse(body)
  const entries: unknown = typeof parsed === 'object' && parsed !== null ? Reflect.get(parsed, 'entries') : undefined
  if (!Array.isArray(entries)) return []
  return entries
    .filter((e: unknown) => typeof e === 'object' && e !== null && Reflect.get(e, 'scope') === SCOPE)
    .map((e: unknown) => String(typeof e === 'object' && e !== null ? Reflect.get(e, 'msg') : ''))
}

async function loadLogger(fetchMock: ReturnType<typeof vi.fn>): Promise<typeof import('../logger.js')> {
  vi.resetModules()
  vi.stubGlobal('fetch', fetchMock)
  const logger = await import('../logger.js')
  logger.configureLogShipping({ serverUrl: 'https://hub.example/', token: 't' })
  return logger
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'))
})

afterEach(async () => {
  const logger = await import('../logger.js')
  logger.configureLogShipping(null)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('ship policy (pure)', () => {
  it('maps each ingest answer to one action', () => {
    expect(classifyShipStatus(200, null)).toEqual({ kind: 'ok' })
    expect(classifyShipStatus(400, null)).toEqual({ kind: 'drop' })
    expect(classifyShipStatus(413, null)).toEqual({ kind: 'split' })
    expect(classifyShipStatus(429, '12')).toEqual({ kind: 'retry', retryAfterMs: 12_000, rateLimited: true })
    expect(classifyShipStatus(429, null)).toEqual({ kind: 'retry', retryAfterMs: null, rateLimited: true })
    expect(classifyShipStatus(500, null)).toEqual({ kind: 'retry', retryAfterMs: null, rateLimited: false })
    expect(classifyShipStatus(503, '5')).toEqual({ kind: 'retry', retryAfterMs: null, rateLimited: false })
  })

  it('reads retry-after as seconds and refuses anything else', () => {
    expect(parseRetryAfterMs('2')).toBe(2000)
    expect(parseRetryAfterMs(' 1.5 ')).toBe(1500)
    expect(parseRetryAfterMs('Wed, 21 Oct 2026 07:28:00 GMT')).toBeNull()
    expect(parseRetryAfterMs('-3')).toBeNull()
    expect(parseRetryAfterMs(null)).toBeNull()
  })

  it('backs off exponentially under a cap, never below what the hub asked', () => {
    expect(shipBackoffMs(1, null)).toBe(SHIP_BACKOFF_BASE_MS)
    expect(shipBackoffMs(2, null)).toBe(SHIP_BACKOFF_BASE_MS * 2)
    expect(shipBackoffMs(3, null)).toBe(SHIP_BACKOFF_BASE_MS * 4)
    expect(shipBackoffMs(40, null)).toBe(SHIP_BACKOFF_CAP_MS)
    expect(shipBackoffMs(1, 30_000)).toBe(30_000)
    expect(shipBackoffMs(3, 1_000)).toBe(SHIP_BACKOFF_BASE_MS * 4)
    expect(shipBackoffMs(1, 24 * 3_600_000)).toBe(SHIP_RETRY_AFTER_CAP_MS)
  })

  it('bounds a batch by entry count and by serialised size, and never returns nothing', () => {
    const queue = ['aaaa', 'bbbb', 'cccc', 'dddd']
    expect(takeShipBatch(queue, 3, 1000).entries).toEqual(['aaaa', 'bbbb', 'cccc'])
    // Each part is 6 characters once quoted.
    expect(takeShipBatch(queue, 10, 13).entries).toEqual(['aaaa', 'bbbb'])
    expect(takeShipBatch(queue, 10, 1).entries).toEqual(['aaaa'])
    expect(takeShipBatch(queue, 10, 1000).parts).toEqual(['"aaaa"', '"bbbb"', '"cccc"', '"dddd"'])
  })
})

describe('utf8Length', () => {
  it('counts bytes, not characters', () => {
    expect(utf8Length('abc')).toBe(3)
    expect(utf8Length('è')).toBe(2)
    expect(utf8Length('€')).toBe(3)
    expect(utf8Length('😀')).toBe(4)
    expect(utf8Length('a€😀')).toBe(Buffer.byteLength('a€😀', 'utf8'))
  })
})

describe('flushing against the ingest', () => {
  it('200: the batch is gone and nothing is resent', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200, { body: { ok: true, ingested: 2, rejected: 0 } }))
    const { log, flushLogsNow, getLogShipStats } = await loadLogger(fetchMock)
    log.error(SCOPE, 'a')
    log.error(SCOPE, 'b')
    await flushLogsNow()
    await flushLogsNow()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sentMessages(fetchMock, 0)).toEqual(['a', 'b'])
    expect(getLogShipStats()).toEqual({ invalid: 0, tooLarge: 0, overflow: 0, rejectedByHub: 0 })
  })

  it('200 with rejected entries: counted, not resent', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200, { body: { ok: true, ingested: 1, rejected: 1 } }))
    const { log, flushLogsNow, getLogShipStats } = await loadLogger(fetchMock)
    log.error(SCOPE, 'a')
    log.error(SCOPE, 'b')
    await flushLogsNow()
    expect(getLogShipStats().rejectedByHub).toBe(1)
  })

  it('400: dropped and counted, never retried', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(400, { body: { ok: false, reason: 'invalid-batch' } }))
    const { log, flushLogsNow, getLogShipStats } = await loadLogger(fetchMock)
    log.error(SCOPE, 'a')
    log.error(SCOPE, 'b')
    await flushLogsNow()
    expect(getLogShipStats().invalid).toBe(2)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(fetchMock.mock.calls.flatMap((_, i) => sentMessages(fetchMock, i))).toEqual(['a', 'b'])
  })

  it('413: the same lines go again in a smaller batch, in order, and nothing is lost', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(413, { body: { ok: false, reason: 'body-too-large' } }))
      .mockResolvedValue(response(200))
    const { log, flushLogsNow, getLogShipStats } = await loadLogger(fetchMock)
    for (const msg of ['a', 'b', 'c', 'd']) log.error(SCOPE, msg)
    await flushLogsNow()
    expect(sentMessages(fetchMock, 0)).toEqual(['a', 'b', 'c', 'd'])
    await flushLogsNow()
    expect(sentMessages(fetchMock, 1)).toEqual(['a', 'b'])
    await flushLogsNow()
    expect(sentMessages(fetchMock, 2)).toEqual(['c', 'd'])
    expect(getLogShipStats().tooLarge).toBe(0)
  })

  it('413 on a single entry: that entry is dropped and counted, the queue moves on', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(413))
      .mockResolvedValue(response(200))
    const { log, flushLogsNow, getLogShipStats } = await loadLogger(fetchMock)
    log.error(SCOPE, 'huge')
    await flushLogsNow()
    expect(getLogShipStats().tooLarge).toBe(1)
    log.error(SCOPE, 'next')
    await flushLogsNow()
    expect(sentMessages(fetchMock, 1)).toEqual(['next'])
  })

  it('413 then a dropped connection: read as the same refusal, once — not as "send it again"', async () => {
    // The hub closes the request it refused, so the next attempt can die on that socket.
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(413))
      .mockRejectedValueOnce(new Error('connection reset'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(response(200))
    const { log, flushLogsNow, getLogShipStats } = await loadLogger(fetchMock)
    for (const msg of ['a', 'b', 'c', 'd']) log.error(SCOPE, msg)
    await flushLogsNow()
    await flushLogsNow()
    expect(sentMessages(fetchMock, 1)).toEqual(['a', 'b'])
    // Shrunk again instead of resent as it was…
    await flushLogsNow()
    expect(sentMessages(fetchMock, 2)).toEqual(['a'])
    // …but only once: the failure after that is an ordinary one, and the line is kept.
    await flushLogsNow()
    expect(sentMessages(fetchMock, 3)).toEqual(['a'])
    expect(getLogShipStats().tooLarge).toBe(0)
  })

  it('413 on a single entry then a dropped connection: the next single entry is dropped, not looped', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(413))
      .mockRejectedValueOnce(new Error('connection reset'))
      .mockResolvedValue(response(200))
    const { log, flushLogsNow, getLogShipStats } = await loadLogger(fetchMock)
    log.error(SCOPE, 'huge')
    await flushLogsNow()
    log.error(SCOPE, 'also huge')
    await flushLogsNow()
    expect(getLogShipStats().tooLarge).toBe(2)
    await flushLogsNow()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('a body known to be over the hub cap is never sent: the entry is dropped and counted', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200))
    const { log, flushLogsNow, getLogShipStats } = await loadLogger(fetchMock)
    log.error(SCOPE, 'x'.repeat(600 * 1024))
    log.error(SCOPE, 'small')
    await flushLogsNow()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(getLogShipStats().tooLarge).toBe(1)
    await flushLogsNow()
    expect(sentMessages(fetchMock, 0)).toEqual(['small'])
  })

  it('429: requeued, silent for retry-after — a fatal flush included — then resent', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(429, { retryAfter: '30', body: { ok: false, reason: 'rate-limited' } }))
      .mockResolvedValue(response(200))
    const { log, flushLogsNow } = await loadLogger(fetchMock)
    log.error(SCOPE, 'a')
    await flushLogsNow()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(29_000)
    await flushLogsNow()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1_000 + SHIP_INTERVAL_MS)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sentMessages(fetchMock, 1)).toEqual(['a'])
  })

  it('500: requeued and retried with a growing gap, not on every tick', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(500, { body: { ok: false, reason: 'ingest-failed' } }))
    const { log } = await loadLogger(fetchMock)
    log.error(SCOPE, 'a')
    // Ticks at 4 s; refusals at 4 s, then 8 s later (12 s), then 16 s later (28 s).
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(sentMessages(fetchMock, 3)).toEqual(['a'])
    // The same minute without the backoff would have been 15 requests.
  })

  it('500: a fatal flush still goes out inside the backoff', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response(500)).mockResolvedValue(response(200))
    const { log, flushLogsNow } = await loadLogger(fetchMock)
    log.error(SCOPE, 'a')
    await flushLogsNow()
    log.error(SCOPE, 'fatal')
    await flushLogsNow()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sentMessages(fetchMock, 1)).toEqual(['a', 'fatal'])
  })

  it('a network failure requeues and is retried on the next tick', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(response(200))
    const { log, flushLogsNow } = await loadLogger(fetchMock)
    log.error(SCOPE, 'a')
    await flushLogsNow()
    await vi.advanceTimersByTimeAsync(SHIP_INTERVAL_MS)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sentMessages(fetchMock, 1)).toEqual(['a'])
  })

  it('says what it dropped, once, on the normal log', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response(400)).mockResolvedValue(response(200))
    const { log, flushLogsNow, useLogStore } = await loadLogger(fetchMock)
    log.error(SCOPE, 'a')
    await flushLogsNow()
    const lines = useLogStore.getState().entries.filter((e) => e.scope === 'log-ship')
    expect(lines).toHaveLength(1)
    expect(lines[0]?.data).toEqual({ invalid: 1, tooLarge: 0, overflow: 0, rejectedByHub: 0 })
  })

  it('the drop report stays on the device in debug mode too', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response(400)).mockResolvedValue(response(200))
    const { log, flushLogsNow, setLogVerbose, useLogStore } = await loadLogger(fetchMock)
    setLogVerbose(true)
    log.error(SCOPE, 'a')
    await flushLogsNow()
    expect(useLogStore.getState().entries.some((e) => e.scope === 'log-ship')).toBe(true)
    log.debug(SCOPE, 'b')
    await flushLogsNow()
    const shippedScopes = fetchMock.mock.calls.flatMap((call) => {
      const init: unknown = call[1]
      const body: unknown = typeof init === 'object' && init !== null ? Reflect.get(init, 'body') : undefined
      const parsed: unknown = typeof body === 'string' ? JSON.parse(body) : null
      const entries: unknown = typeof parsed === 'object' && parsed !== null ? Reflect.get(parsed, 'entries') : null
      return Array.isArray(entries) ? entries.map((e: unknown) => (typeof e === 'object' && e !== null ? Reflect.get(e, 'scope') : null)) : []
    })
    expect(shippedScopes).toEqual([SCOPE, SCOPE])
  })
})
