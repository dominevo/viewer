import { describe, it, expect } from 'vitest'
import {
  StepWatch,
  stepWentWrongWay,
  STEP_WATCH_MAX_LINES,
  STEP_WATCH_MAX_PRESENTED_LINES,
  STEP_WATCH_WINDOW_MS,
} from '../step-watch.js'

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

describe('StepWatch', () => {
  it('says nothing while no press is being watched', () => {
    const h = harness()
    h.watch.position(1000)
    h.watch.presented(1000)
    h.watch.note('seek')
    h.watch.sent('seek')
    expect(h.lines).toEqual([])
  })

  it('names the press id on every line and summarises once', () => {
    const h = harness()
    h.watch.position(5000)
    h.watch.begin('s7', 1)
    h.watch.sent('stepFrame', { dir: 1 })
    h.watch.position(5040)
    h.watch.presented(5040)
    h.fire()
    expect(h.lines.every((l) => l.data.stepId === 's7')).toBe(true)
    expect(h.lines.filter((l) => l.msg === 'step:settled')).toHaveLength(1)
    const settled = h.lines.find((l) => l.msg === 'step:settled')
    expect(settled?.data).toMatchObject({ answers: 1, silent: false, wrongWay: false, baseEpochMs: 5000 })
  })

  it('flags a forward step that lands behind where it started (the rewind)', () => {
    const h = harness()
    h.watch.position(60_000)
    h.watch.begin('s1', 1)
    h.watch.position(50_000)
    const answer = h.lines.find((l) => l.msg === 'step:answer:position')
    expect(answer?.data).toMatchObject({ epochMs: 50_000, deltaMs: -10_000, wrongWay: true })
    h.fire()
    expect(h.lines.find((l) => l.msg === 'step:settled')?.data.wrongWay).toBe(true)
  })

  it('disposed inside the window, it forgets the press and never summarises it', () => {
    const h = harness()
    h.watch.begin('s8', 1)
    const before = h.lines.length
    h.watch.dispose()
    expect(h.watch.activeId()).toBeNull()
    h.fire()
    expect(h.lines).toHaveLength(before)
  })

  it('reports a press nobody answered as silent', () => {
    const h = harness()
    h.watch.begin('s2', -1)
    h.fire()
    expect(h.lines.find((l) => l.msg === 'step:settled')?.data).toMatchObject({ silent: true, answers: 0 })
  })

  it('tags a pointer move that follows the press, and stops after the window', () => {
    const h = harness()
    h.watch.begin('s3', 1)
    h.advance(900)
    h.watch.note('send', { t: 'seek', epoch: 1 })
    expect(h.lines.at(-1)?.msg).toBe('step:after-step')
    expect(h.lines.at(-1)?.data).toMatchObject({ stepId: 's3', sinceMs: 900, what: 'send' })
    h.advance(STEP_WATCH_WINDOW_MS)
    h.watch.note('send', { t: 'seek', epoch: 2 })
    expect(h.lines.filter((l) => l.msg === 'step:after-step')).toHaveLength(1)
    expect(h.watch.activeId()).toBeNull()
  })

  it('is bounded: a burst of notes cannot flood the pipe', () => {
    const h = harness()
    h.watch.begin('s4', 1)
    for (let i = 0; i < 100; i += 1) h.watch.note('send')
    expect(h.lines.length).toBeLessThanOrEqual(STEP_WATCH_MAX_LINES + 1)
  })

  it('closes the previous press when a new one starts', () => {
    const h = harness()
    h.watch.begin('a', 1)
    h.watch.begin('b', 1)
    expect(h.lines.find((l) => l.msg === 'step:settled')?.data).toMatchObject({ stepId: 'a', reason: 'superseded' })
    expect(h.watch.activeId()).toBe('b')
  })

  it('tags every line with the camera', () => {
    const h = harness()
    h.watch.begin('s9', 1)
    h.watch.sent('x')
    h.watch.state('paused')
    h.watch.position(1)
    h.watch.presented(1)
    h.watch.note('n')
    h.watch.refused('why')
    h.fire()
    expect(h.lines.length).toBeGreaterThan(6)
    for (const l of h.lines) expect(l.data.tags, l.msg).toEqual({ deviceId: 42 })
  })

  describe('a seek (jog) step', () => {
    function presentedLines(h: ReturnType<typeof harness>): Line[] {
      return h.lines.filter((l) => l.msg === 'step:answer:presented')
    }

    it('says every distinct presented frame with its delta to the target, until it lands on it', () => {
      const h = harness()
      h.watch.presented(100_000)
      h.watch.beginSeek('s3ch-12', 110_000)
      h.watch.presented(100_040)
      h.watch.presented(100_040) // same frame again: not a new phase
      h.watch.presented(103_000)
      h.watch.presented(109_980) // on the target: the last phase
      h.watch.presented(110_040) // after settling: silent
      const lines = presentedLines(h)
      expect(lines.map((l) => l.data.epochMs)).toEqual([100_040, 103_000, 109_980])
      expect(lines.map((l) => l.data.targetDeltaMs)).toEqual([-9960, -7000, -20])
      expect(lines.map((l) => l.data.onTarget)).toEqual([false, false, true])
      for (const l of lines) {
        expect(l.data.stepId).toBe('s3ch-12')
        expect(l.data.tags).toEqual({ deviceId: 42 })
      }
    })

    it('bounds the presented lines of one step and does not spend the shared line budget', () => {
      const h = harness()
      h.watch.beginSeek('s', 1_000_000)
      for (let i = 0; i < 200; i += 1) h.watch.presented(100_000 + i * 10)
      const n = presentedLines(h).length
      expect(n).toBeGreaterThan(STEP_WATCH_MAX_LINES)
      expect(n).toBeLessThanOrEqual(STEP_WATCH_MAX_PRESENTED_LINES)
      h.watch.note('late')
      expect(h.lines.some((l) => l.msg === 'step:after-step')).toBe(true)
    })

    it('carries the target and whether it landed in the settled summary', () => {
      const h = harness()
      h.watch.beginSeek('s', 110_000)
      h.watch.presented(103_000)
      h.fire()
      expect(h.lines.find((l) => l.msg === 'step:settled')?.data).toMatchObject({
        targetEpochMs: 110_000,
        landedOnTarget: false,
      })
    })

    it('a frame step keeps its old behaviour (no per-frame presented lines)', () => {
      const h = harness()
      h.watch.begin('f', 1)
      h.watch.presented(1000)
      h.watch.presented(1040)
      h.watch.presented(1080)
      expect(presentedLines(h)).toHaveLength(1)
    })
  })

  it('stepWentWrongWay is direction aware and unknown-safe', () => {
    expect(stepWentWrongWay(1, 1000, 400)).toBe(true)
    expect(stepWentWrongWay(-1, 1000, 1600)).toBe(true)
    expect(stepWentWrongWay(1, 1000, 1040)).toBe(false)
    expect(stepWentWrongWay(1, null, 0)).toBe(false)
  })
})
