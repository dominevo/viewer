import { describe, it, expect } from 'vitest'
import { StepWatch, STEP_WATCH_MAX_FRAME_LINES, STEP_WATCH_WINDOW_MS } from '../step-watch.js'
import { PRESENTED_REPORT_MS, presentedReportDue } from '../recorded-track-session.js'

interface Line {
  readonly msg: string
  readonly data: Record<string, unknown>
}

function harness() {
  let now = 10_000
  let pending: (() => void) | null = null
  const lines: Line[] = []
  const watch = new StepWatch({
    deviceId: 42,
    now: () => now,
    setTimer: (fn) => {
      pending = fn
      return 1
    },
    clearTimer: () => {
      pending = null
    },
    emit: (msg, data) => lines.push({ msg, data }),
  })
  return {
    watch,
    lines,
    advance: (ms: number): void => {
      now += ms
    },
    fire: (): void => pending?.(),
  }
}

describe('the presented-frame report window (planning#1295)', () => {
  it('throttles outside a step window and reports every frame inside it', () => {
    // 33 ms between frames: the 200 ms throttle drops most of them.
    expect(presentedReportDue(1033, 1000, false)).toBe(false)
    expect(presentedReportDue(1000 + PRESENTED_REPORT_MS, 1000, false)).toBe(true)
    expect(presentedReportDue(1033, 1000, true)).toBe(true)
    expect(presentedReportDue(1001, 1000, true)).toBe(true)
  })

  it('is open exactly while a press is being watched', () => {
    const h = harness()
    expect(h.watch.activeId()).toBeNull()
    h.watch.begin('s1', 1)
    expect(h.watch.activeId()).toBe('s1')
    h.advance(STEP_WATCH_WINDOW_MS + 1)
    expect(h.watch.activeId()).toBeNull()
  })

  it('logs EVERY presented frame in the window, under the press id', () => {
    const h = harness()
    h.watch.begin('s9', 1)
    for (let i = 0; i < 30; i += 1) {
      h.advance(33)
      h.watch.presented(5000 + i * 33)
    }
    const frames = h.lines.filter((l) => l.msg === 'step:frame')
    expect(frames).toHaveLength(30)
    expect(frames.every((l) => l.data.stepId === 's9')).toBe(true)
    expect(frames.every((l) => (l.data.tags as { deviceId: number }).deviceId === 42)).toBe(true)
    expect(frames[1]?.data).toMatchObject({ epochMs: 5033, stepMs: 33 })
  })

  it('is capped per window, and says nothing once the window has closed', () => {
    const h = harness()
    h.watch.begin('s2', 1)
    for (let i = 0; i < STEP_WATCH_MAX_FRAME_LINES + 50; i += 1) h.watch.presented(5000 + i)
    expect(h.lines.filter((l) => l.msg === 'step:frame')).toHaveLength(STEP_WATCH_MAX_FRAME_LINES)
    h.fire()
    const before = h.lines.length
    h.watch.presented(9999)
    expect(h.lines).toHaveLength(before)
  })

  it('a new press gets a fresh frame budget', () => {
    const h = harness()
    h.watch.begin('a', 1)
    for (let i = 0; i < STEP_WATCH_MAX_FRAME_LINES + 5; i += 1) h.watch.presented(i)
    h.watch.begin('b', 1)
    h.watch.presented(1)
    expect(h.lines.filter((l) => l.msg === 'step:frame' && l.data.stepId === 'b')).toHaveLength(1)
  })
})

describe('a jog seek opens the same watch a frame step does', () => {
  it('begins under the host id, with the direction read from the last known position', () => {
    const h = harness()
    h.watch.position(100_000)
    h.watch.beginSeek('s3', 90_000)
    h.watch.beginSeek('s4', 110_000)
    const begins = h.lines.filter((l) => l.msg === 'step:begin')
    expect(begins.map((l) => [l.data.stepId, l.data.dir, l.data.seekEpochMs])).toEqual([
      ['s3', -1, 90_000],
      ['s4', 1, 110_000],
    ])
  })

  it('logs what follows under the jog id', () => {
    const h = harness()
    h.watch.beginSeek('jog-1', 70_000)
    h.watch.position(70_000)
    h.watch.presented(70_000)
    expect(h.lines.every((l) => l.data.stepId === 'jog-1')).toBe(true)
    expect(h.lines.some((l) => l.msg === 'step:answer:position')).toBe(true)
  })
})
