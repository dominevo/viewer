/**
 * The on-device log file (planning#1110): write-once-per-flush segments, rolled
 * by size, with the oldest removed so the whole set stays under one budget.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLogFileSink, isLogSegmentName, type LogFileStore } from '../log-file-sink.js'
import type { LogEntry } from '../logger.js'

interface FakeStore extends LogFileStore {
  readonly files: Map<string, string>
  readonly writes: string[]
  failWrites: boolean
}

function fakeStore(initial: Readonly<Record<string, string>> = {}): FakeStore {
  const files = new Map<string, string>(Object.entries(initial))
  const store: FakeStore = {
    files,
    writes: [],
    failWrites: false,
    list: () => Promise.resolve([...files.keys()]),
    size: (name) => Promise.resolve(files.get(name)?.length ?? null),
    read: (name) => Promise.resolve(files.get(name) ?? ''),
    write: (name, contents) => {
      if (store.failWrites) return Promise.reject(new Error('disk full'))
      store.writes.push(name)
      files.set(name, contents)
      return Promise.resolve()
    },
    remove: (name) => {
      files.delete(name)
      return Promise.resolve()
    },
  }
  return store
}

let nextId = 0
const entry = (msg: string): LogEntry => ({
  id: ++nextId,
  ts: Date.parse('2026-12-10T10:00:00.000Z'),
  level: 'info',
  scope: 'spec',
  msg,
})

const LAUNCH = 1_800_000_000_000
const segments = (store: FakeStore): string[] => [...store.files.keys()].filter(isLogSegmentName).sort()
const totalSize = (store: FakeStore): number => segments(store).reduce((n, name) => n + (store.files.get(name)?.length ?? 0), 0)

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('log file sink', () => {
  it('persists nothing until the flush delay, then one segment with the lines in order', async () => {
    const store = fakeStore()
    const sink = createLogFileSink({ store, launchAt: LAUNCH, flushDelayMs: 3000 })
    sink.write(entry('first'))
    sink.write(entry('second'))
    await vi.advanceTimersByTimeAsync(2999)
    expect(segments(store)).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(segments(store)).toEqual([`dominevo-${LAUNCH}-0000.log`])
    expect(store.files.get(`dominevo-${LAUNCH}-0000.log`)).toBe(
      '2026-12-10T10:00:00.000Z INFO  [spec] first\n2026-12-10T10:00:00.000Z INFO  [spec] second\n',
    )
  })

  it('rolls to a new segment at the size limit and never lets one exceed it', async () => {
    const store = fakeStore()
    const sink = createLogFileSink({ store, launchAt: LAUNCH, segmentMaxBytes: 200, totalMaxBytes: 100_000 })
    for (let i = 0; i < 30; i += 1) {
      sink.write(entry(`line ${String(i).padStart(2, '0')}`))
      if (i % 5 === 4) await sink.flush()
    }
    expect(segments(store).length).toBeGreaterThan(3)
    for (const name of segments(store)) expect(store.files.get(name)?.length ?? 0).toBeLessThanOrEqual(200)
    const all = await sink.readAll()
    expect(all.split('\n').filter((l) => l !== '').map((l) => l.slice(-7))).toEqual(
      Array.from({ length: 30 }, (_, i) => `line ${String(i).padStart(2, '0')}`),
    )
  })

  it('keeps the whole set under the budget by removing the oldest segments', async () => {
    const store = fakeStore()
    const sink = createLogFileSink({ store, launchAt: LAUNCH, segmentMaxBytes: 200, totalMaxBytes: 600 })
    for (let round = 0; round < 10; round += 1) {
      for (let i = 0; i < 10; i += 1) sink.write(entry(`r${round} line ${i}`))
      await sink.flush()
      expect(totalSize(store)).toBeLessThanOrEqual(600)
    }
    const all = await sink.readAll()
    expect(all.endsWith('[spec] r9 line 9\n')).toBe(true)
    expect(all).not.toContain('r0 line 0')
    // The oldest went first: what is left is a contiguous tail.
    expect(segments(store)[0]).not.toBe(`dominevo-${LAUNCH}-0000.log`)
  })

  it('a new launch starts its own segment, keeps the previous launch readable and charges it to the budget', async () => {
    const previous = `dominevo-${LAUNCH - 5000}-0002.log`
    const store = fakeStore({ [previous]: 'previous launch\n' })
    const sink = createLogFileSink({ store, launchAt: LAUNCH, segmentMaxBytes: 200, totalMaxBytes: 100_000 })
    sink.write(entry('this launch'))
    await sink.flush()
    expect(store.files.get(previous)).toBe('previous launch\n')
    expect(store.writes).toEqual([`dominevo-${LAUNCH}-0000.log`])
    expect(await sink.readAll()).toBe('previous launch\n2026-12-10T10:00:00.000Z INFO  [spec] this launch\n')

    const tight = createLogFileSink({ store, launchAt: LAUNCH + 1, segmentMaxBytes: 200, totalMaxBytes: 60 })
    tight.write(entry('later launch'))
    await tight.flush()
    expect(store.files.has(previous)).toBe(false)
    expect(segments(store)).toEqual([`dominevo-${LAUNCH + 1}-0000.log`])
  })

  it('leaves files it does not own alone', async () => {
    const store = fakeStore({ 'notes.txt': 'x'.repeat(5000), 'dominevo-export.log': 'y'.repeat(5000) })
    const sink = createLogFileSink({ store, launchAt: LAUNCH, segmentMaxBytes: 200, totalMaxBytes: 300 })
    for (let i = 0; i < 20; i += 1) sink.write(entry(`line ${i}`))
    await sink.flush()
    expect(store.files.get('notes.txt')?.length).toBe(5000)
    expect(store.files.get('dominevo-export.log')?.length).toBe(5000)
    expect(await sink.readAll()).not.toContain('yyyy')
  })

  it('a failed write is counted and reported once, and the lines land on the next flush', async () => {
    const store = fakeStore()
    const onFailure = vi.fn()
    const sink = createLogFileSink({ store, launchAt: LAUNCH, onFailure })
    store.failWrites = true
    sink.write(entry('kept'))
    await sink.flush()
    sink.write(entry('also kept'))
    await sink.flush()
    expect(sink.stats().writeFailures).toBe(2)
    expect(onFailure).toHaveBeenCalledTimes(1)
    store.failWrites = false
    await sink.flush()
    expect(await sink.readAll()).toBe(
      '2026-12-10T10:00:00.000Z INFO  [spec] kept\n2026-12-10T10:00:00.000Z INFO  [spec] also kept\n',
    )
  })

  it('bounds what it holds in memory while the disk refuses, and counts what that cost', async () => {
    const store = fakeStore()
    store.failWrites = true
    const sink = createLogFileSink({ store, launchAt: LAUNCH, segmentMaxBytes: 200, totalMaxBytes: 1000 })
    for (let i = 0; i < 200; i += 1) sink.write(entry(`line ${i}`))
    await sink.flush()
    expect(sink.stats().droppedLines).toBeGreaterThan(0)
    store.failWrites = false
    sink.write(entry('last'))
    await sink.flush()
    const all = await sink.readAll()
    expect(all.endsWith('[spec] last\n')).toBe(true)
    expect(totalSize(store)).toBeLessThanOrEqual(1000)
  })

  it('clear removes every segment — earlier launches and unwritten lines included — and nothing else', async () => {
    const previous = `dominevo-${LAUNCH - 5000}-0000.log`
    const store = fakeStore({ [previous]: 'previous launch\n', 'notes.txt': 'mine' })
    const sink = createLogFileSink({ store, launchAt: LAUNCH, segmentMaxBytes: 200, totalMaxBytes: 100_000 })
    for (let i = 0; i < 12; i += 1) sink.write(entry(`written ${i}`))
    await sink.flush()
    sink.write(entry('still in memory'))
    await sink.clear()
    expect(segments(store)).toEqual([])
    expect(store.files.get('notes.txt')).toBe('mine')
    // The pending line went with it: no timer brings it back.
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await sink.readAll()).toBe('')

    sink.write(entry('after clear'))
    expect(await sink.readAll()).toBe('2026-12-10T10:00:00.000Z INFO  [spec] after clear\n')
  })

  it('a clear asked for during a flush wins: the write under way does not resurrect the file', async () => {
    const store = fakeStore()
    const sink = createLogFileSink({ store, launchAt: LAUNCH })
    sink.write(entry('being written'))
    const flushing = sink.flush()
    const clearing = sink.clear()
    await Promise.all([flushing, clearing])
    expect(segments(store)).toEqual([])
    expect(await sink.readAll()).toBe('')
  })

  it('truncates one enormous line instead of letting it exceed a segment', async () => {
    const store = fakeStore()
    const sink = createLogFileSink({ store, launchAt: LAUNCH, segmentMaxBytes: 200 })
    sink.write(entry('z'.repeat(5000)))
    await sink.flush()
    const name = segments(store)[0] ?? ''
    expect(store.files.get(name)?.length ?? 0).toBeLessThanOrEqual(200)
    expect(store.files.get(name)?.endsWith('\n')).toBe(true)
  })
})
