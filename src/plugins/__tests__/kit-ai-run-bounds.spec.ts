/** Nothing an engine does, or fails to do, keeps a run or an engine waiting for ever. Time is moved by hand. */
import { describe, expect, it } from 'vitest'
import type { AiEngineSlots } from '../kit-ai-slots.js'
import { AI_ENGINE_SETTLE_TIMEOUT_MS, AI_RUN_TIMEOUT_MS } from '../kit-ai-timers.js'
import { deviceReady, fakeDeviceEngine, flush } from './kit-ai-fakes.js'
import { ALL_AGREED, GUT, PROMPT, rig } from './kit-ai-run-rig.js'

const ERROR = { status: 'error' }
const BUSY = { status: 'busy' }
const TIMED_OUT = 'ai-run verb=generate engine=device-model reach=device outcome=error detail=timed-out ms=0 inputChars=15 outputChars=0 batch=1'
const FREED = 'ai-run-event verb=generate engine=device-model reach=device event=engine-freed-unsettled'
const events = (messages: readonly string[]): readonly string[] => messages.filter((message) => message.startsWith('ai-run-event'))

describe('a run that does not settle', () => {
  it('is ended as error after the bound, the engine is told to stop, and it is logged', async () => {
    const r = rig()
    const run = r.runner.generate(PROMPT)
    let settled = false
    void run.result.then(() => {
      settled = true
    })
    const isSettled = (): boolean => settled
    r.time.advance(AI_RUN_TIMEOUT_MS - 1)
    await flush()
    expect(isSettled()).toBe(false)
    expect(r.device.runs.generate[0]?.cancels()).toBe(0)
    r.time.advance(1)
    expect(await run.result).toEqual(ERROR)
    expect(r.device.runs.generate[0]?.cancels()).toBe(1)
    expect(r.messages()).toEqual([TIMED_OUT])
    expect(r.runner.running()).toBe(0)
    // Over for the app; a cancel now reaches nobody.
    run.cancel()
    expect(r.device.runs.generate[0]?.cancels()).toBe(1)
  })

  it('keeps its engine taken until the engine settles, and frees it after the second bound when it never does', async () => {
    const r = rig()
    const run = r.runner.generate(PROMPT)
    r.time.advance(AI_RUN_TIMEOUT_MS)
    await run.result
    expect(await r.runner.generate(PROMPT).result).toEqual(BUSY)
    r.time.advance(AI_ENGINE_SETTLE_TIMEOUT_MS - 1)
    expect(await r.runner.generate(PROMPT).result).toEqual(BUSY)
    r.time.advance(1)
    expect(events(r.messages())).toEqual([FREED])
    const next = r.runner.generate(PROMPT)
    expect(r.device.runs.total()).toBe(2)
    // The first engine run answers at last: it gives back nothing that is not its own.
    r.device.runs.generate[0]?.finish(GUT)
    await flush()
    expect(await r.runner.generate(PROMPT).result).toEqual(BUSY)
    r.device.runs.generate[1]?.finish(GUT)
    expect(await next.result).toMatchObject({ status: 'done', text: 'Gut' })
    expect(r.time.pending()).toBe(0)
  })

  it('ends a run on an engine that takes several the same way, and arms nothing for its slot', async () => {
    const r = rig({ settings: { ...ALL_AGREED, engineChoice: 'hub' } })
    const run = r.runner.generate(PROMPT)
    r.time.advance(AI_RUN_TIMEOUT_MS)
    expect(await run.result).toEqual(ERROR)
    expect(r.hub.runs.generate[0]?.cancels()).toBe(1)
    expect(r.time.pending()).toBe(0)
  })
})

describe('an engine that was told to stop and does not settle', () => {
  it('is freed after the bound when the run was cancelled, with a line', async () => {
    const r = rig()
    const run = r.runner.generate(PROMPT)
    run.cancel()
    expect(await run.result).toEqual({ status: 'cancelled' })
    r.time.advance(AI_ENGINE_SETTLE_TIMEOUT_MS - 1)
    expect(await r.runner.generate(PROMPT).result).toEqual(BUSY)
    expect(events(r.messages())).toEqual([])
    r.time.advance(1)
    expect(events(r.messages())).toEqual([FREED])
    r.runner.generate(PROMPT)
    expect(r.device.runs.total()).toBe(2)
  })

  it('is freed after the bound also when its cancel threw', async () => {
    const r = rig({ device: fakeDeviceEngine('device-model', deviceReady(), { translator: false, cancelThrows: true }) })
    r.runner.generate(PROMPT).cancel()
    r.time.advance(AI_ENGINE_SETTLE_TIMEOUT_MS)
    expect(events(r.messages())).toEqual(['ai-run-event verb=generate engine=device-model reach=device event=cancel-failed', FREED])
    r.runner.generate(PROMPT)
    expect(r.device.runs.total()).toBe(2)
  })

  it('says nothing and leaves no timer when the engine settles in time', async () => {
    const r = rig()
    r.runner.generate(PROMPT).cancel()
    expect(r.time.pending()).toBe(1)
    r.device.runs.generate[0]?.finish({ status: 'cancelled' })
    await flush()
    expect(r.time.pending()).toBe(0)
    r.time.advance(AI_RUN_TIMEOUT_MS + AI_ENGINE_SETTLE_TIMEOUT_MS)
    expect(events(r.messages())).toEqual([])
  })
})

describe('no timer is left behind', () => {
  it('by a run that ends, fails, is refused or is cancelled on an engine that takes several', async () => {
    const r = rig()
    const done = r.runner.generate(PROMPT)
    expect(r.time.pending()).toBe(1)
    r.device.runs.generate[0]?.finish(GUT)
    await done.result
    expect(r.time.pending()).toBe(0)
    const broken = r.runner.generate(PROMPT)
    r.device.runs.generate[1]?.reject()
    await broken.result
    expect(r.time.pending()).toBe(0)
    r.set({ ...ALL_AGREED, enabled: false })
    await r.runner.generate(PROMPT).result
    r.set({ ...ALL_AGREED, engineChoice: 'hub' })
    r.runner.generate(PROMPT)
    r.runner.generate(PROMPT)
    r.runner.cancelAll()
    expect(r.time.pending()).toBe(0)
    expect(r.time.armed()).toBe(4)
    expect(r.runner.running()).toBe(0)
  })
})

describe('a run that never becomes one', () => {
  it('frees the engine and leaves no run and no timer when the launch throws', async () => {
    const r = rig({ device: fakeDeviceEngine('device-model', deviceReady(), { translator: false, throwsOnStart: true }) })
    expect(await r.runner.generate(PROMPT).result).toEqual(ERROR)
    expect(r.runner.running()).toBe(0)
    expect(r.time.armed()).toBe(0)
    // Not busy: the slot was given back.
    expect(await r.runner.generate(PROMPT).result).toEqual(ERROR)
    expect(r.messages()).toHaveLength(2)
  })

  it('answers error, and writes a line, when something the runner stands on throws', async () => {
    const slots: AiEngineSlots = {
      held: () => {
        throw new Error('slots broke')
      },
      take: () => () => undefined,
    }
    const r = rig({ slots })
    expect(await r.runner.generate(PROMPT).result).toEqual(ERROR)
    expect(r.messages()).toEqual(['ai-run verb=generate outcome=error ms=0 inputChars=0 outputChars=0 batch=1'])
    expect(r.runner.running()).toBe(0)
    expect(r.time.pending()).toBe(0)
  })
})
