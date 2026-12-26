import { describe, it, expect, vi } from 'vitest'
import {
  UNLOCK_EVENTS,
  armHighlightSoundUnlock,
  playHighlightTone,
  resetHighlightSoundForTest,
  stopHighlightTones,
  type ToneContext,
} from '../highlight-sound'

type Listener = () => void

/** A window that only records add/remove and can dispatch a gesture. */
function fakeWindow() {
  const listeners = new Map<string, Set<Listener>>()
  const target = {
    addEventListener: (e: string, fn: Listener) => {
      const set = listeners.get(e) ?? new Set<Listener>()
      set.add(fn)
      listeners.set(e, set)
    },
    removeEventListener: (e: string, fn: Listener) => {
      listeners.get(e)?.delete(fn)
    },
  }
  const count = (): number => [...listeners.values()].reduce((n, s) => n + s.size, 0)
  const fire = (e: string): void => {
    for (const fn of [...(listeners.get(e) ?? [])]) fn()
  }
  return { target: target as unknown as Window, count, fire }
}

/** A context that stays suspended until `allowResume` is set (iOS: only a
 *  touchend / click gesture may resume it). */
function fakeContext() {
  const ctx = {
    state: 'suspended',
    resumes: 0,
    allowResume: false,
    currentTime: 0,
    destination: {} as AudioNode,
    resume(): Promise<void> {
      ctx.resumes += 1
      if (ctx.allowResume) ctx.state = 'running'
      return Promise.resolve()
    },
    createOscillator: () => ({}) as OscillatorNode,
    createGain: () => ({}) as GainNode,
  }
  const asTone: ToneContext = ctx
  return { ctx, asTone }
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

describe('highlight sound unlock (iOS resumes only from touchend / click)', () => {
  it('listens to touchend and click, not just touchstart', () => {
    expect(UNLOCK_EVENTS).toContain('touchend')
    expect(UNLOCK_EVENTS).toContain('click')
  })

  it('keeps its listeners while the context stays suspended and retries resume() per gesture', async () => {
    const { ctx, asTone } = fakeContext()
    resetHighlightSoundForTest(asTone)
    const win = fakeWindow()
    armHighlightSoundUnlock(win.target)
    const armed = win.count()
    expect(armed).toBe(UNLOCK_EVENTS.length)

    win.fire('touchstart') // iOS refuses resume() here
    await flush()
    expect(ctx.resumes).toBe(1)
    expect(win.count()).toBe(armed)

    win.fire('pointerdown')
    await flush()
    expect(ctx.resumes).toBe(2)
    expect(win.count()).toBe(armed)
  })

  it('removes every listener once the context is running', async () => {
    const { ctx, asTone } = fakeContext()
    resetHighlightSoundForTest(asTone)
    const win = fakeWindow()
    armHighlightSoundUnlock(win.target)

    win.fire('touchstart')
    await flush()
    expect(win.count()).toBeGreaterThan(0)

    ctx.allowResume = true
    win.fire('touchend')
    await flush()
    expect(ctx.state).toBe('running')
    expect(win.count()).toBe(0)
  })

  it('arming twice does not double the listeners', () => {
    const { asTone } = fakeContext()
    resetHighlightSoundForTest(asTone)
    const win = fakeWindow()
    armHighlightSoundUnlock(win.target)
    armHighlightSoundUnlock(win.target)
    expect(win.count()).toBe(UNLOCK_EVENTS.length)
  })
})

it('a tone is cut short when its camera leaves the page, the note still due included', () => {
  const { ctx } = fakeContext()
  const stop = vi.fn()
  const param = { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }
  const node = { connect: vi.fn(), start: vi.fn(), stop, frequency: param, gain: param }
  resetHighlightSoundForTest(
    Object.assign(ctx, { state: 'running', createOscillator: () => node, createGain: () => node }),
  )
  expect(playHighlightTone('beep', 'low')).toBe('played')
  stop.mockClear()
  stopHighlightTones()
  expect(stop).toHaveBeenCalledWith()
  resetHighlightSoundForTest(null)
})
