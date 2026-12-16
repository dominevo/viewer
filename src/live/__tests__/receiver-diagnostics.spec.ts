import { describe, expect, it, vi } from 'vitest'
import {
  DISTRESS_LOG_MIN_INTERVAL_MS,
  INITIAL_DIAGNOSTICS,
  classifyDistress,
  startReceiverDiagnostics,
  stepDiagnostics,
  type DiagnosticLine,
  type DiagnosticsInput,
  type DiagnosticsState,
  type ReceiverStats,
} from '../receiver-diagnostics'

const base: ReceiverStats = {
  framesDecoded: 100,
  framesDropped: 0,
  freezeCount: 0,
  pliCount: 0,
  availableKbps: null,
}
const grow = (over: Partial<ReceiverStats>): ReceiverStats => ({ ...base, ...over })

describe('classifyDistress', () => {
  it('a connected tile that decoded nothing since the last read is a zero-decode stall', () => {
    expect(classifyDistress(base, grow({}), true)).toBe('zero-decode')
  })
  it('the same standstill on a tile that is not meant to be playing is nothing', () => {
    expect(classifyDistress(base, grow({}), false)).toBeNull()
  })
  it('no previous read is no verdict', () => {
    expect(classifyDistress(null, base, true)).toBeNull()
  })
  it('a freeze, a PLI burst and >10% dropped frames each name themselves', () => {
    expect(classifyDistress(base, grow({ framesDecoded: 160, freezeCount: 1 }), true)).toBe('freeze')
    expect(classifyDistress(base, grow({ framesDecoded: 160, pliCount: 3 }), true)).toBe('pli-burst')
    expect(classifyDistress(base, grow({ framesDecoded: 150, framesDropped: 10 }), true)).toBe('frames-dropped')
  })
  it('two PLIs, 10% drops and unmeasured counters are not distress', () => {
    expect(classifyDistress(base, grow({ framesDecoded: 160, pliCount: 2 }), true)).toBeNull()
    expect(classifyDistress(base, grow({ framesDecoded: 190, framesDropped: 10 }), true)).toBeNull()
    const blind: ReceiverStats = { ...base, framesDecoded: null, freezeCount: null, pliCount: null, framesDropped: null }
    expect(classifyDistress(blind, blind, true)).toBeNull()
  })
})

function input(over: Partial<DiagnosticsInput>): DiagnosticsInput {
  return { atMs: 0, epoch: 1, stats: base, servedProfile: null, connected: true, ...over }
}

function run(inputs: readonly DiagnosticsInput[]): { lines: DiagnosticLine[]; state: DiagnosticsState } {
  let state = INITIAL_DIAGNOSTICS
  const lines: DiagnosticLine[] = []
  for (const i of inputs) {
    const step = stepDiagnostics(state, i)
    state = step.state
    lines.push(...step.lines)
  }
  return { lines, state }
}

describe('stepDiagnostics', () => {
  it('a calm session writes nothing, however long it runs', () => {
    const calm = Array.from({ length: 60 }, (_, i) =>
      input({ atMs: i * 2000, stats: grow({ framesDecoded: 100 + i * 60 }), servedProfile: 'mid' }),
    )
    expect(run(calm).lines).toEqual([])
  })

  it('logs a change of served profile once, not the first sighting', () => {
    const out = run([
      input({ atMs: 0, servedProfile: 'low' }),
      input({ atMs: 2000, stats: grow({ framesDecoded: 160 }), servedProfile: 'low' }),
      input({ atMs: 4000, stats: grow({ framesDecoded: 220 }), servedProfile: 'high' }),
      input({ atMs: 6000, stats: grow({ framesDecoded: 280 }), servedProfile: 'high' }),
    ])
    expect(out.lines.map((l) => [l.msg, l.data.from, l.data.to])).toEqual([
      ['served profile changed', 'low', 'high'],
    ])
  })

  it('rate-limits a stall to one line per interval and writes again after it', () => {
    const stalled = (atMs: number): DiagnosticsInput => input({ atMs })
    const out = run([
      stalled(0),
      stalled(2000),
      stalled(4000),
      stalled(2000 + DISTRESS_LOG_MIN_INTERVAL_MS - 1),
      stalled(2000 + DISTRESS_LOG_MIN_INTERVAL_MS),
    ])
    expect(out.lines.map((l) => l.msg)).toEqual(['receiver distress', 'receiver distress'])
    expect(out.lines[0]?.data.kind).toBe('zero-decode')
    expect(out.lines[0]?.data.framesDecodedDelta).toBe(0)
  })

  it('a replaced PeerConnection re-baselines: reset counters are not a stall or a drop', () => {
    const out = run([
      input({ atMs: 0, stats: grow({ framesDecoded: 5000, framesDropped: 900 }) }),
      input({ atMs: 2000, epoch: 2, stats: grow({ framesDecoded: 0, framesDropped: 0 }) }),
    ])
    expect(out.lines).toEqual([])
  })

  it('carries the available incoming bitrate when the browser has it', () => {
    const out = run([input({ atMs: 0 }), input({ atMs: 2000, stats: grow({ availableKbps: 2300 }) })])
    expect(out.lines[0]?.data.availableIncomingBitrateKbps).toBe(2300)
  })
})

describe('startReceiverDiagnostics', () => {
  function harness(read: () => Promise<{ epoch: number; stats: ReceiverStats } | null>) {
    let tick: () => void = () => undefined
    const cleared: unknown[] = []
    const emitted: DiagnosticLine[] = []
    const errors: unknown[] = []
    let clock = 0
    const stop = startReceiverDiagnostics({
      intervalMs: 2000,
      now: () => (clock += 2000),
      setInterval: (fn) => {
        tick = fn
        return 'h'
      },
      clearInterval: (h) => cleared.push(h),
      read,
      servedProfile: () => null,
      connected: () => true,
      emit: (l) => emitted.push(l),
      onReadError: (e) => errors.push(e),
    })
    return { tick: () => tick(), stop, cleared, emitted, errors }
  }
  const flush = async (): Promise<void> => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  }

  it('emits a stall line while running', async () => {
    const h = harness(async () => ({ epoch: 1, stats: base }))
    h.tick()
    await flush()
    h.tick()
    await flush()
    expect(h.emitted.map((l) => l.msg)).toEqual(['receiver distress'])
  })

  it('stop clears the timer and drops a read still in flight', async () => {
    let release: (v: { epoch: number; stats: ReceiverStats }) => void = () => undefined
    let calls = 0
    const h = harness(() => {
      calls += 1
      if (calls === 1) return Promise.resolve({ epoch: 1, stats: base })
      return new Promise((r) => (release = r))
    })
    h.tick() // baseline read
    await flush()
    h.tick() // second read would be a zero-decode stall, held in flight
    h.stop()
    expect(h.cleared).toEqual(['h'])
    release({ epoch: 1, stats: base })
    await flush()
    expect(h.emitted).toEqual([])
  })

  it('a failed read is reported, not swallowed; after stop it is not', async () => {
    const boom = new Error('getStats failed')
    const h = harness(() => Promise.reject(boom))
    h.tick()
    await flush()
    expect(h.errors).toEqual([boom])
    h.stop()
    h.tick()
    await flush()
    expect(h.errors).toEqual([boom])
  })

  it('does nothing when there is no connection yet', async () => {
    const read = vi.fn(async () => null)
    const h = harness(read)
    h.tick()
    await flush()
    expect(h.emitted).toEqual([])
  })
})
