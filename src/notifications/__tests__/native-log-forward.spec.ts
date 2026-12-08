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

const { forwardNativeLogs, NATIVE_LOG_CURSOR_KEY } = await import('../native-log-forward.js')
const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default

const entry = (ts: number, level = 'info') => ({
  id: `id${ts}`,
  ts,
  level,
  tag: 'nse',
  message: `m${ts}`,
  source: 'nse',
})

beforeEach(async () => {
  readLogs.mockReset()
  kit.isPushKitAvailable = true
  calls.length = 0
  await AsyncStorage.removeItem(NATIVE_LOG_CURSOR_KEY)
})

describe('forwardNativeLogs', () => {
  it('feeds each entry at its level, scope push-kit, with source and tag in the line', async () => {
    readLogs.mockResolvedValue([entry(10), entry(20, 'error')])
    expect(await forwardNativeLogs()).toBe(2)
    expect(calls).toEqual([
      ['info', 'push-kit', '[nse:nse] m10', { at: 10 }],
      ['error', 'push-kit', '[nse:nse] m20', { at: 20 }],
    ])
  })

  it('asks only for what is newer than the last forwarded ts, so nothing is forwarded twice', async () => {
    readLogs.mockResolvedValueOnce([entry(10), entry(20)]).mockResolvedValueOnce([])
    await forwardNativeLogs()
    await forwardNativeLogs()
    expect(readLogs.mock.calls.map((c) => c[0])).toEqual([0, 20])
    expect(await AsyncStorage.getItem(NATIVE_LOG_CURSOR_KEY)).toBe('20')
  })

  it('does not advance the cursor when the batch could not be handed over', async () => {
    readLogs.mockResolvedValue([entry(10)])
    calls.length = 0
    const original = calls.push.bind(calls)
    calls.push = (...items) => {
      if (items[0]?.[0] === 'info') throw new Error('logger down')
      return original(...items)
    }
    expect(await forwardNativeLogs()).toBe(0)
    expect(await AsyncStorage.getItem(NATIVE_LOG_CURSOR_KEY)).toBeNull()
  })

  it('concurrent calls share one read', async () => {
    readLogs.mockResolvedValue([entry(5)])
    await Promise.all([forwardNativeLogs(), forwardNativeLogs()])
    expect(readLogs).toHaveBeenCalledTimes(1)
  })

  it('is a no-op without the native module', async () => {
    kit.isPushKitAvailable = false
    expect(await forwardNativeLogs()).toBe(0)
    expect(readLogs).not.toHaveBeenCalled()
    expect(await AsyncStorage.getItem(NATIVE_LOG_CURSOR_KEY)).toBeNull()
  })
})
