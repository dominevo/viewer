/** How long a chat may take: a wait for each piece of the answer, and a ceiling for all of it (planning#1563). */
import { describe, expect, it } from 'vitest'

import { AI_CHAT_CEILING_MS, AI_RUN_TIMEOUT_MS } from '../kit-ai-timers.js'
import { LIMITS, deviceReady, fakeDeviceEngine, flush } from './kit-ai-fakes.js'
import { ALL_AGREED, GUT, PROMPT, rig } from './kit-ai-run-rig.js'

const ERROR = { status: 'error' }
const TURNS = [
  { role: 'person', text: 'a' },
  { role: 'assistant', text: 'b' },
  { role: 'person', text: 'c' },
] as const

/** A chat that is going on a device engine, and whether it has settled. */
function going() {
  const r = rig({ device: fakeDeviceEngine('device-model', deviceReady(), { chat: true }) })
  const run = r.runner.chat({ turns: TURNS, languages: ['de'], onProgress: () => undefined })
  let settled = false
  void run.result.then(() => {
    settled = true
  })
  const isSettled = async (): Promise<boolean> => {
    await flush()
    return settled
  }
  return { ...r, run, isSettled, asked: () => r.device.runs.chat }
}

describe('the wait for the next piece of an answer', () => {
  it('ends the run when nothing comes, from the start and after a piece', async () => {
    const silent = going()
    silent.time.advance(AI_RUN_TIMEOUT_MS - 1)
    expect(await silent.isSettled()).toBe(false)
    silent.time.advance(1)
    expect(await silent.run.result).toEqual(ERROR)
    expect(silent.asked()[0]?.cancels()).toBe(1)

    const stuck = going()
    stuck.time.advance(AI_RUN_TIMEOUT_MS - 1)
    stuck.asked()[0]?.request.onText('G')
    stuck.time.advance(AI_RUN_TIMEOUT_MS - 1)
    expect(await stuck.isSettled()).toBe(false)
    stuck.time.advance(1)
    expect(await stuck.run.result).toEqual(ERROR)
    expect(stuck.messages().at(-1)).toContain('outcome=error detail=timed-out')
  })

  it('starts again with every text and every phase of the model’s work: a slow model that writes is not cut', async () => {
    const r = going()
    const [engine] = r.asked()
    r.time.advance(AI_RUN_TIMEOUT_MS - 1)
    engine?.request.onHeard()
    r.time.advance(AI_RUN_TIMEOUT_MS - 1)
    engine?.request.onText('G')
    r.time.advance(AI_RUN_TIMEOUT_MS - 1)
    expect(await r.isSettled()).toBe(false)
    engine?.finish(GUT)
    expect(await r.run.result).toMatchObject({ status: 'done', text: 'Gut' })
    expect(r.time.pending()).toBe(0)
  })

  it('does not start again with an empty text, nor when the engine is asked again, nor with a late word of the attempt that ended', async () => {
    const r = going()
    r.time.advance(AI_RUN_TIMEOUT_MS - 1)
    r.asked()[0]?.request.onText('')
    r.asked()[0]?.finish({ status: 'too-long', limits: LIMITS })
    await flush()
    expect(r.asked()).toHaveLength(2)
    r.asked()[0]?.request.onHeard()
    r.asked()[0]?.request.onText('late')
    r.time.advance(1)
    expect(await r.run.result).toEqual(ERROR)
  })
})

describe('the ceiling of a chat', () => {
  it('ends an answer that never stops, and no word of it starts a new wait', async () => {
    const r = going()
    const [engine] = r.asked()
    const step = AI_CHAT_CEILING_MS / 10
    expect(step).toBeLessThan(AI_RUN_TIMEOUT_MS)
    for (let passed = 0; passed < AI_CHAT_CEILING_MS - step; passed += step) {
      r.time.advance(step)
      engine?.request.onText(`G${passed}`)
    }
    r.time.advance(step - 1)
    expect(await r.isSettled()).toBe(false)
    r.time.advance(1)
    expect(await r.run.result).toEqual(ERROR)
    expect(engine?.cancels()).toBe(1)
    const armed = r.time.armed()
    engine?.request.onText('still here')
    engine?.request.onHeard()
    expect(r.time.armed()).toBe(armed)
  })

  it('leaves no timer behind when the chat is stopped', async () => {
    const r = going()
    r.asked()[0]?.request.onText('G')
    r.run.cancel()
    r.asked()[0]?.finish({ status: 'cancelled' })
    await flush()
    expect(r.time.pending()).toBe(0)
  })
})

describe('the other verbs', () => {
  it('have one bound for all of it, however much they write', async () => {
    const r = rig({ settings: { ...ALL_AGREED, engineChoice: 'hub' } })
    const run = r.runner.stream({ ...PROMPT, onText: () => undefined })
    r.time.advance(AI_RUN_TIMEOUT_MS - 1)
    r.hub.runs.stream[0]?.request.onText('G')
    r.time.advance(1)
    expect(await run.result).toEqual(ERROR)
  })
})
