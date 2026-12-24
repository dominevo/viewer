// @vitest-environment jsdom
/**
 * One line per return to the app (planning#1531).
 *
 * "The app is completely reloaded when I come back" has three readings: a new runtime, a framed app
 * that ran again, or content that emptied. The line under test names which one happened, from the
 * device, without a reproduction. The first half is the ledger on its own; the second half is the
 * wiring through the real `AppPhaseTracer`, where a line that is never emitted would go unnoticed.
 */
import React from 'react'
import { render, act, cleanup } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

import { emitAppState, emitMemoryWarning, setTestAppState } from '../../testing/app-state-control.js'
import { AppPhaseTracer } from '../AppPhaseTracer.js'
import { LIFECYCLE_SCOPE } from '../lifecycle-trace.js'
import { RETURN_SETTLE_MS, ReturnLedger, frameLoadReason, returnLedger, traceRuntimeStart } from '../return-ledger.js'

const { controller, info } = vi.hoisted(() => ({
  controller: {
    suspendForBackground: vi.fn(() => 'suspend'),
    handleForeground: vi.fn(async (_awayMs: number | null) => 'resumed'),
  },
  info: vi.fn(),
}))

vi.mock('../ConnectionProvider.js', () => ({
  useConnection: () => ({ controller, state: 'connected', startingUp: false }),
}))

vi.mock('../../lib/logger.js', () => ({
  log: { info, warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
}))

interface LoggedLine {
  readonly scope: unknown
  readonly message: unknown
  readonly meta: unknown
}

function returnLines(): readonly LoggedLine[] {
  return info.mock.calls
    .map((call): LoggedLine => ({ scope: call[0], message: call[1], meta: call[2] }))
    .filter((line) => line.message === 'app return')
}

describe('frameLoadReason', () => {
  const base = { loadKey: 'hub-1|addon-a|app.js@1.0.0#1', version: '1.0.0', attempt: 0 }

  it('names the first load of a frame', () => {
    expect(frameLoadReason(null, base)).toBe('first')
  })

  it('names a new bundle version', () => {
    expect(frameLoadReason(base, { ...base, loadKey: 'hub-1|addon-a|app.js@1.1.0#1', version: '1.1.0' })).toBe('version')
  })

  it('names a retry the operator asked for', () => {
    expect(frameLoadReason(base, { ...base, attempt: 1 })).toBe('retry')
  })

  it('tells a load the app started by itself from the retry a person asked for', () => {
    expect(frameLoadReason(base, { ...base, attempt: 1 }, 'recovery')).toBe('recovery')
    expect(frameLoadReason(base, { ...base, attempt: 1 }, 'person')).toBe('retry')
  })

  it('names a change of what is loaded that is not a version', () => {
    expect(frameLoadReason(base, { ...base, loadKey: 'hub-2|addon-a|app.js@1.0.0#1' })).toBe('source')
  })
})

describe('ReturnLedger', () => {
  it('reports a frame that was not loaded again as kept', () => {
    const ledger = new ReturnLedger()
    ledger.noteFrameLoad('app-a', 'first')
    ledger.noteDeparture()
    expect(ledger.settle(41_000)).toEqual({
      runtime: 'kept',
      awayMs: 41_000,
      frames: [{ app: 'app-a', outcome: 'kept', reasons: [] }],
      remounted: 0,
      memoryWarnings: 0,
      updateReload: false,
    })
  })

  it('reports a frame loaded again while away or on the way back, with why', () => {
    const ledger = new ReturnLedger()
    ledger.noteFrameLoad('app-a', 'first')
    ledger.noteDeparture()
    ledger.noteFrameLoad('app-a', 'source')
    const report = ledger.settle(63_000)
    expect(report.frames).toEqual([{ app: 'app-a', outcome: 'remounted', reasons: ['source'] }])
    expect(report.remounted).toBe(1)
  })

  it('reports a frame that was there on the way out and is gone', () => {
    const ledger = new ReturnLedger()
    ledger.noteFrameLoad('app-a', 'first')
    ledger.noteDeparture()
    ledger.noteFrameGone('app-a')
    expect(ledger.settle(1_000).frames).toEqual([{ app: 'app-a', outcome: 'dropped', reasons: [] }])
  })

  it('does not call an app first opened after the return a remount', () => {
    const ledger = new ReturnLedger()
    ledger.noteFrameLoad('app-a', 'first')
    ledger.noteDeparture()
    ledger.noteFrameLoad('app-b', 'first')
    const report = ledger.settle(2_000)
    expect(report.frames).toEqual([
      { app: 'app-a', outcome: 'kept', reasons: [] },
      { app: 'app-b', outcome: 'opened', reasons: ['first'] },
    ])
    expect(report.remounted).toBe(0)
  })

  it('counts memory warnings once, in the return that follows them', () => {
    const ledger = new ReturnLedger()
    ledger.noteMemoryWarning()
    ledger.noteDeparture()
    ledger.noteMemoryWarning()
    expect(ledger.settle(5_000).memoryWarnings).toBe(2)
    ledger.noteDeparture()
    expect(ledger.settle(5_000).memoryWarnings).toBe(0)
  })

  it('starts every return from a clean slate', () => {
    const ledger = new ReturnLedger()
    ledger.noteFrameLoad('app-a', 'first')
    ledger.noteDeparture()
    ledger.noteFrameLoad('app-a', 'version')
    ledger.settle(1_000)
    ledger.noteDeparture()
    expect(ledger.settle(1_000).frames).toEqual([{ app: 'app-a', outcome: 'kept', reasons: [] }])
  })
})

describe('traceRuntimeStart', () => {
  beforeEach(() => info.mockClear())

  it('says the runtime is new, how long ago the old one left and whether an update replaced it', () => {
    traceRuntimeStart('ota-reload', 1_000, () => 8_000)
    expect(returnLines()).toEqual([
      {
        scope: LIFECYCLE_SCOPE,
        message: 'app return',
        meta: { runtime: 'new', awayMs: 7_000, previousExit: 'ota-reload', updateReload: true, frames: [], remounted: 0, memoryWarnings: null },
      },
    ])
  })

  it('does not invent an away time it was never told', () => {
    traceRuntimeStart('backgrounded', null, () => 8_000)
    expect(returnLines()[0]?.meta).toMatchObject({ runtime: 'new', awayMs: null, updateReload: false })
  })
})

describe('AppPhaseTracer — the return line', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    info.mockClear()
    returnLedger.reset()
    setTestAppState('active')
    render(React.createElement(AppPhaseTracer))
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    setTestAppState('active')
  })

  it('writes one line per return, once the return has settled', () => {
    returnLedger.noteFrameLoad('app-a', 'first')
    act(() => emitAppState('inactive'))
    act(() => emitAppState('background'))
    vi.advanceTimersByTime(41_000)
    act(() => emitMemoryWarning())
    act(() => emitAppState('active'))
    expect(returnLines()).toHaveLength(0)
    vi.advanceTimersByTime(RETURN_SETTLE_MS)
    expect(returnLines()).toEqual([
      {
        scope: LIFECYCLE_SCOPE,
        message: 'app return',
        meta: {
          runtime: 'kept',
          awayMs: 41_000,
          frames: [{ app: 'app-a', outcome: 'kept', reasons: [] }],
          remounted: 0,
          memoryWarnings: 1,
          updateReload: false,
        },
      },
    ])
  })

  it('names a frame that ran again after the return', () => {
    returnLedger.noteFrameLoad('app-a', 'first')
    act(() => emitAppState('background'))
    act(() => emitAppState('active'))
    returnLedger.noteFrameLoad('app-a', 'version')
    vi.advanceTimersByTime(RETURN_SETTLE_MS)
    expect(returnLines()[0]?.meta).toMatchObject({ frames: [{ app: 'app-a', outcome: 'remounted', reasons: ['version'] }], remounted: 1 })
  })

  it('still writes the line when the app leaves again before the return settled', () => {
    act(() => emitAppState('background'))
    act(() => emitAppState('active'))
    act(() => emitAppState('background'))
    expect(returnLines()).toHaveLength(1)
    vi.advanceTimersByTime(RETURN_SETTLE_MS)
    expect(returnLines()).toHaveLength(1)
  })

  it('writes nothing for a glance that never left the app', () => {
    act(() => emitAppState('inactive'))
    act(() => emitAppState('active'))
    vi.advanceTimersByTime(RETURN_SETTLE_MS)
    expect(returnLines()).toHaveLength(0)
  })
})
