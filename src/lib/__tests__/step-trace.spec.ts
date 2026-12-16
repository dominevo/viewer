import { describe, it, expect } from 'vitest'
import { StepTracer, STEP_WINDOW_MS, STEP_AFTER_MAX_LINES } from '../step-trace.js'
import { embedLogLevel } from '../../live/embed-log-level.js'
import { shouldShip } from '../logger.js'

function tracer() {
  let now = 1000
  return { t: new StepTracer(() => now, 'x-'), advance: (ms: number): void => { now += ms } }
}

describe('StepTracer', () => {
  it('numbers each press uniquely', () => {
    const { t } = tracer()
    expect(t.begin('jog-back').id).toBe('x-1')
    expect(t.begin('frame-forward').id).toBe('x-2')
  })

  it('has nothing active before the first press', () => {
    expect(tracer().t.active()).toBeNull()
  })

  it('tags the window after a press with the id and the age', () => {
    const { t, advance } = tracer()
    const press = t.begin('jog-forward')
    advance(700)
    expect(t.active()).toMatchObject({ id: press.id, kind: 'jog-forward', sinceMs: 700 })
  })

  it('closes the window after STEP_WINDOW_MS', () => {
    const { t, advance } = tracer()
    t.begin('jog-back')
    advance(STEP_WINDOW_MS + 1)
    expect(t.active()).toBeNull()
    expect(t.takeAfterSlot()).toBeNull()
  })

  it('caps the after-step lines per press, and a new press has a fresh budget', () => {
    const { t } = tracer()
    t.begin('frame-back')
    let taken = 0
    for (let i = 0; i < 100; i += 1) if (t.takeAfterSlot() !== null) taken += 1
    expect(taken).toBe(STEP_AFTER_MAX_LINES)
    t.begin('frame-back')
    expect(t.takeAfterSlot()).not.toBeNull()
  })
})

describe('step diagnostics reach the hub with debug mode OFF', () => {
  it('ships the app scope and the embed scope at info', () => {
    expect(shouldShip('info', 'playback:step', false)).toBe(true)
    expect(embedLogLevel('step')).toBe('info')
    expect(shouldShip('info', 'embed:step', false)).toBe(true)
  })
})
