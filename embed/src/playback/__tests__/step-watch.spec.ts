import { describe, it, expect } from 'vitest'
import {
  StepWatch,
  stepWentWrongWay,
  STEP_WATCH_MAX_LINES,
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

  it('stepWentWrongWay is direction aware and unknown-safe', () => {
    expect(stepWentWrongWay(1, 1000, 400)).toBe(true)
    expect(stepWentWrongWay(-1, 1000, 1600)).toBe(true)
    expect(stepWentWrongWay(1, 1000, 1040)).toBe(false)
    expect(stepWentWrongWay(1, null, 0)).toBe(false)
  })
})
