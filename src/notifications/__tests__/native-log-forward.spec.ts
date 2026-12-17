import { beforeEach, describe, expect, it, vi } from 'vitest'

const readLogs = vi.fn()
const kit = { isPushKitAvailable: true, readLogs }
vi.mock('dominevo-push-kit', () => kit)
const calls: Array<[string, string, string, unknown]> = []
vi.mock('../../lib/logger.js', () => ({
  log: {
    info: (s: string, m: string, d: unknown) => calls.push(['info', s, m, d]),
    warn: (s: string, m: string, d: unknown) => calls.push(['warn', s, m, d]),
    error: (s: string, m: string, d: unknown) => calls.push(['error', s, m, d]),
    debug: vi.fn(),
  },
}))

const { forwardNativeLogs, forwardNativeLogsOnce, NATIVE_LOG_CURSOR_KEY } = await import('../native-log-forward.js')
const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default

interface FakeEntry {
  id: string
  seq: number
  ts: number
  level: string
  tag: string
  message: string
  source: string
  metadata?: Record<string, string>
}

const entry = (seq: number, source = 'nse', level = 'info', ts = seq): FakeEntry => ({
  id: `id${source}${seq}`,
  seq,
  ts,
  level,
  tag: 't',
  message: `m${seq}`,
  source,
})

/** A fake store: per source, the entries it holds. */
function serve(store: Record<string, FakeEntry[]>): void {
  readLogs.mockImplementation(async (source: string, after: number, limit: number) =>
    (store[source] ?? []).filter((e) => e.seq > after).slice(0, limit),
  )
}

const cursors = async () => JSON.parse((await AsyncStorage.getItem(NATIVE_LOG_CURSOR_KEY)) ?? '{}')

beforeEach(async () => {
  readLogs.mockReset()
  kit.isPushKitAvailable = true
  calls.length = 0
  await AsyncStorage.removeItem(NATIVE_LOG_CURSOR_KEY)
})

describe('forwardNativeLogs', () => {
  it('feeds each entry at its level, scope push-kit, with source and tag in the line', async () => {
    serve({ nse: [entry(10), entry(20, 'nse', 'error')] })
    expect(await forwardNativeLogs()).toBe(2)
    expect(calls).toEqual([
      ['info', 'push-kit', '[nse:t] m10', { at: 10 }],
      ['error', 'push-kit', '[nse:t] m20', { at: 20 }],
    ])
  })

  it('lifts a numeric-string metadata deviceId to a numeric top-level deviceId, and only a numeric one', async () => {
    serve({
      nce: [
        { ...entry(1, 'nce'), metadata: { deviceId: '42', t: '9' } },
        { ...entry(2, 'nce'), metadata: { deviceId: 'abc' } },
        { ...entry(3, 'nce') },
      ],
    })
    await forwardNativeLogs()
    const data = calls.map((c) => c[3] as { deviceId?: unknown })
    expect(data[0]?.deviceId).toBe(42)
    expect(data[1]?.deviceId).toBeUndefined()
    expect(data[2]?.deviceId).toBeUndefined()
  })

  it('asks per source only for what is after that source cursor: nothing is forwarded twice', async () => {
    serve({ nse: [entry(10), entry(20)] })
    await forwardNativeLogs()
    readLogs.mockClear()
    await forwardNativeLogs()
    expect(readLogs.mock.calls.filter((c) => c[0] === 'nse').map((c) => c[1])).toEqual([20])
    expect((await cursors()).nse).toBe(20)
  })

  it('a late line from another source with an OLDER timestamp is still forwarded', async () => {
    const store: Record<string, FakeEntry[]> = { app: [entry(500, 'app', 'info', 5000)] }
    serve(store)
    await forwardNativeLogs()
    store.nse = [entry(7, 'nse', 'info', 100)] // flushed later, ts far older than the app line
    expect(await forwardNativeLogs()).toBe(1)
    expect(calls.at(-1)?.[2]).toBe('[nse:t] m7')
  })

  it('lines sharing one timestamp across a batch boundary are neither lost nor repeated', async () => {
    const same = Array.from({ length: 700 }, (_, i) => entry(i + 1, 'nse', 'info', 42))
    serve({ nse: same })
    expect(await forwardNativeLogs()).toBe(500)
    expect(await forwardNativeLogs()).toBe(200)
    expect(await forwardNativeLogs()).toBe(0)
    expect(calls.map((c) => c[2])).toEqual(same.map((e) => `[nse:t] ${e.message}`))
  })

  it('does not advance a cursor when the batch could not be handed over', async () => {
    serve({ nse: [entry(10)] })
    const original = calls.push.bind(calls)
    calls.push = (...items) => {
      if (items[0]?.[0] === 'info') throw new Error('logger down')
      return original(...items)
    }
    try {
      expect(await forwardNativeLogs()).toBe(0)
    } finally {
      calls.push = original
    }
    expect(await AsyncStorage.getItem(NATIVE_LOG_CURSOR_KEY)).toBeNull()
  })

  it('concurrent calls share one run', async () => {
    serve({ nse: [entry(5)] })
    await Promise.all([forwardNativeLogs(), forwardNativeLogs()])
    expect(readLogs.mock.calls.filter((c) => c[0] === 'nse')).toHaveLength(1)
  })

  it('is a no-op without the native module', async () => {
    kit.isPushKitAvailable = false
    expect(await forwardNativeLogs()).toBe(0)
    expect(readLogs).not.toHaveBeenCalled()
    expect(await AsyncStorage.getItem(NATIVE_LOG_CURSOR_KEY)).toBeNull()
  })
})

describe('forwardNativeLogsOnce (app start)', () => {
  it('forwards the lines the extensions wrote while the app was in the background, and only once per process', async () => {
    serve({ nse: [entry(10), entry(20)] })
    expect(await forwardNativeLogsOnce()).toBe(2)
    expect(calls.map((c) => c[2])).toEqual(['[nse:t] m10', '[nse:t] m20'])
    readLogs.mockClear()
    expect(await forwardNativeLogsOnce()).toBe(0)
    expect(readLogs).not.toHaveBeenCalled()
  })
})
