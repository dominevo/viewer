/** A run survives everything it does not own: the engine, the app's input, the log sink, a cancel that fails. */
import { describe, expect, it } from 'vitest'
import { createAiEngineReader, type AiEngineRun, type AiEngineTextRequest } from '../kit-ai-engine.js'
import { createAiEngineSlots } from '../kit-ai-slots.js'
import type { AiGenerateInput, AiRequirement, AiTextResult, AiTranslateInput } from '../kit-ai-types.js'
import { deviceReady, fakeDeviceEngine, flush, pretend, type FakeDeviceEngine } from './kit-ai-fakes.js'
import { ALL_AGREED, GUT, OBJECT_SCHEMA, PROMPT, rig } from './kit-ai-run-rig.js'

const ERROR = { status: 'error' }
const GENERATE: AiRequirement = { task: 'generate', languages: ['de'] }
const SECRET = 'Geheimnis'
const SECRET_PROMPT: AiGenerateInput = { prompt: SECRET, languages: ['de'] }
const ERROR_LINE = 'ai-run verb=generate engine=device-model reach=device outcome=error ms=0 inputChars=15 outputChars=0 batch=1'

/** A device engine whose `generate` is the spec's own. */
function deviceWith(generate: (request: AiEngineTextRequest) => AiEngineRun<AiTextResult>): FakeDeviceEngine {
  const base = fakeDeviceEngine('device-model', deviceReady(), { translator: false })
  const model = base.engine.model
  return { ...base, engine: { ...base.engine, model: model === null ? null : { ...model, generate } } }
}

describe('an engine that answers nothing or nonsense', () => {
  it.each([null, undefined, 'done', 7, {}, { status: 'weird' }, { status: 'done' }])('settles as error when the engine answers %j, frees it and says so', async (answer) => {
    const slots = createAiEngineSlots()
    const r = rig({ slots })
    const run = r.runner.generate(PROMPT)
    r.device.runs.generate[0]?.finish(pretend(answer))
    await flush()
    expect(await Promise.race([run.result, Promise.resolve('never settled')])).toEqual(ERROR)
    expect(slots.held('device-model')).toBe(false)
    expect(r.messages()).toEqual([ERROR_LINE])
  })

  it.each<readonly [string, unknown]>([
    ['a text that is not a string', { text: 5, truncated: false }],
    ['no word on whether it was cut', { text: 'Gut' }],
    ['a word on the cut that is not a boolean', { text: 'Gut', truncated: 'no' }],
    ['no value at all', null],
  ])('does not hand the app %s', async (_what, value) => {
    const r = rig()
    const run = r.runner.generate(PROMPT)
    r.device.runs.generate[0]?.finish({ status: 'done', value: pretend(value) })
    expect(await run.result).toEqual(ERROR)
    const streamed = r.runner.stream({ ...PROMPT, onText: () => undefined })
    r.device.runs.stream[0]?.finish({ status: 'done', value: pretend(value) })
    expect(await streamed.result).toEqual(ERROR)
  })

  it.each<readonly [string, unknown]>([
    ['a translation that is not a string', { texts: ['eins', 2], engine: 'translator' }],
    ['an engine name it does not know', { texts: ['eins', 'zwei'], engine: 'something-else' }],
    ['more translations than texts', { texts: ['eins', 'zwei', 'drei'], engine: 'model' }],
    ['texts that are not a list', { texts: 'eins zwei', engine: 'model' }],
  ])('does not hand the app %s', async (_what, value) => {
    const r = rig()
    const run = r.runner.translate({ texts: ['uno', 'due'], from: 'it', to: 'de' })
    r.translator.runs.translate[0]?.finish({ status: 'done', value: pretend(value) })
    expect(await run.result).toEqual(ERROR)
  })

  it('does not hand the app a structured answer without a value', async () => {
    const r = rig()
    const run = r.runner.structured({ ...PROMPT, schema: OBJECT_SCHEMA })
    r.device.runs.structured[0]?.finish({ status: 'done', value: pretend({}) })
    expect(await run.result).toEqual(ERROR)
  })
})

describe('a failure is rebuilt, never forwarded', () => {
  it.each<readonly [string, unknown, unknown]>([
    ['an error with a message', { status: 'error', message: `cannot answer ${SECRET}`, stack: SECRET }, ERROR],
    ['a refusal by something that is not a refuser', { status: 'refused', by: `the prompt said ${SECRET}` }, ERROR],
    ['a refusal with more than who refused', { status: 'refused', by: 'model', text: SECRET }, { status: 'refused', by: 'model' }],
    ['a reason that is not one of the reasons', { status: 'unavailable', reason: `model said ${SECRET}` }, ERROR],
    ['a reach that is not a reach', { status: 'consent-needed', reach: SECRET }, ERROR],
    ['a wait that is not a number', { status: 'limit-reached', retryAfterMs: SECRET }, { status: 'limit-reached', retryAfterMs: null }],
    ['too-long without limits', { status: 'too-long', limits: SECRET }, { status: 'too-long', limits: deviceReady().limits }],
    ['a status it does not know', { status: SECRET }, ERROR],
  ])('answers %s with words of the contract only, in the result and in the log', async (_what, answered, expected) => {
    const r = rig()
    const run = r.runner.generate(SECRET_PROMPT)
    r.device.runs.generate[0]?.finish(pretend(answered))
    const result = await run.result
    expect(result).toEqual(expected)
    expect(JSON.stringify(result)).not.toContain(SECRET)
    expect(JSON.stringify(r.log.lines)).not.toContain(SECRET)
  })
})

describe('nothing a run meets makes it throw', () => {
  it.each<readonly [string, () => AiEngineRun<AiTextResult>]>([
    ['hands back a run without a result', () => pretend({ cancel: () => undefined })],
    ['hands back nothing', () => pretend(undefined)],
    [
      'hands back a result whose then throws',
      () =>
        pretend({
          result: {
            then: () => {
              throw new Error('then broke')
            },
          },
          cancel: () => undefined,
        }),
    ],
  ])('answers error and frees the engine when it %s', async (_what, generate) => {
    const slots = createAiEngineSlots()
    const r = rig({ slots, device: deviceWith(generate) })
    expect(() => r.runner.generate(PROMPT)).not.toThrow()
    await flush()
    expect(slots.held('device-model')).toBe(false)
    expect(await r.runner.generate(PROMPT).result).toEqual(ERROR)
    expect(slots.held('device-model')).toBe(false)
    // No cancel of a run that is over is kept.
    expect(() => r.runner.cancelAll()).not.toThrow()
    expect(r.messages().every((message) => message === ERROR_LINE)).toBe(true)
  })

  it.each<readonly [string, unknown]>([
    ['no prompt', { languages: ['de'] }],
    ['a prompt that is not a text', { prompt: 5, languages: ['de'] }],
    ['no languages', { prompt: 'Hallo' }],
    ['nothing', null],
  ])('answers error without calling an engine when the app passes %s', async (_what, input) => {
    const r = rig()
    const bad = pretend<AiGenerateInput>(input)
    expect(() => r.runner.generate(bad)).not.toThrow()
    expect(await r.runner.generate(bad).result).toEqual(ERROR)
    expect(await r.runner.structured({ ...bad, schema: OBJECT_SCHEMA }).result).toEqual(ERROR)
    expect(await r.runner.stream({ ...bad, onText: () => undefined }).result).toEqual(ERROR)
    expect(r.device.runs.total() + r.hub.runs.total()).toBe(0)
    r.runner.generate(PROMPT)
    expect(r.device.runs.total()).toBe(1)
  })

  it.each<readonly [string, unknown]>([
    ['no texts', { from: 'it', to: 'de' }],
    ['a text that is not a text', { texts: ['uno', 2], from: 'it', to: 'de' }],
    ['no target language', { texts: ['uno'], from: 'it' }],
  ])('answers error without calling an engine when the app translates with %s', async (_what, input) => {
    const r = rig()
    const bad = pretend<AiTranslateInput>(input)
    expect(() => r.runner.translate(bad)).not.toThrow()
    expect(await r.runner.translate(bad).result).toEqual(ERROR)
    expect(r.translator.runs.total() + r.hub.runs.total()).toBe(0)
  })

  it('finishes a run, and cancels one, with a log sink that throws', async () => {
    const sink = (): void => {
      throw new Error('log broke')
    }
    const r = rig({ sink })
    const run = r.runner.generate(PROMPT)
    r.device.runs.generate[0]?.finish(GUT)
    expect(await run.result).toMatchObject({ status: 'done', text: 'Gut' })
    const second = r.runner.generate(PROMPT)
    expect(() => second.cancel()).not.toThrow()
    expect(await second.result).toEqual({ status: 'cancelled' })
    expect(await rig({ sink, settings: { ...ALL_AGREED, enabled: false } }).runner.generate(PROMPT).result).toEqual({ status: 'unavailable', reason: 'switched-off' })
  })
})

describe('an engine whose status cannot be read', () => {
  it('that never gave one cannot have run anything: automatic takes the hub that is ready', () => {
    const r = rig()
    r.device.breakStatus(true)
    expect(r.runner.availability(GENERATE)).toMatchObject({ state: 'available', reach: 'hub-local' })
    r.runner.generate(PROMPT)
    expect(r.hub.runs.generate).toHaveLength(1)
    expect(r.device.runs.total()).toBe(0)
  })

  it('that gave one before stops the automatic walk, and is taken again at its next good status', async () => {
    const r = rig()
    expect(r.runner.availability(GENERATE)).toMatchObject({ state: 'available', reach: 'device' })
    r.device.breakStatus(true)
    expect(r.runner.availability(GENERATE)).toEqual({ state: 'unknown' })
    expect(await r.runner.generate(PROMPT).result).toEqual(ERROR)
    r.device.breakStatus(false)
    r.device.set(pretend({ state: 'working' }))
    expect(r.runner.availability(GENERATE)).toEqual({ state: 'unknown' })
    expect(r.hub.runs.total() + r.device.runs.total()).toBe(0)
    r.device.set(deviceReady())
    expect(r.runner.availability(GENERATE)).toMatchObject({ state: 'available', reach: 'device' })
    // The person can still pick the hub themselves.
    r.device.breakStatus(true)
    r.set({ ...ALL_AGREED, engineChoice: 'hub' })
    expect(r.runner.availability(GENERATE)).toMatchObject({ state: 'available', reach: 'hub-local' })
  })

  it('a text the device refused does not reach the hub when the retry meets one status read that throws', async () => {
    const r = rig()
    const first = r.runner.generate(SECRET_PROMPT)
    r.device.runs.generate[0]?.finish({ status: 'refused', by: 'guardrail' })
    expect(await first.result).toEqual({ status: 'refused', by: 'guardrail' })
    r.device.breakStatus(true)
    expect(await r.runner.generate(SECRET_PROMPT).result).toEqual(ERROR)
    expect(r.hub.runs.total()).toBe(0)
    r.device.breakStatus(false)
    const again = r.runner.generate(SECRET_PROMPT)
    expect(r.device.runs.generate).toHaveLength(2)
    r.device.runs.generate[1]?.finish({ status: 'refused', by: 'guardrail' })
    await again.result
    expect(r.hub.runs.total()).toBe(0)
    expect(r.messages().filter((message) => message.startsWith('ai-engine'))).toEqual([
      'ai-engine engine=device-model status=failed',
      'ai-engine engine=device-model status=answering',
    ])
  })

  it('remembers a status across the runners of one shell when they share the reader', () => {
    const reader = createAiEngineReader()
    const device = fakeDeviceEngine('device-model', deviceReady(), { translator: false })
    const one = rig({ device, reader })
    const two = rig({ device, reader })
    expect(one.runner.availability(GENERATE)).toMatchObject({ state: 'available', reach: 'device' })
    device.breakStatus(true)
    expect(two.runner.availability(GENERATE)).toEqual({ state: 'unknown' })
  })

  it('is not-supported when the person allows this device only', async () => {
    const r = rig({ settings: { ...ALL_AGREED, engineChoice: 'device' } })
    r.device.breakStatus(true)
    expect(await r.runner.generate(PROMPT).result).toEqual({ status: 'unavailable', reason: 'not-supported' })
  })

  it('counts a status that is not a status the same way, and does not throw on it', async () => {
    const r = rig({ settings: { ...ALL_AGREED, engineChoice: 'device' } })
    r.device.set(pretend({ ...deviceReady(), limits: undefined }))
    expect(() => r.runner.generate(PROMPT)).not.toThrow()
    expect(await r.runner.generate(PROMPT).result).toEqual({ status: 'unavailable', reason: 'not-supported' })
    r.device.set(pretend({ state: 'ready', reach: 'hub-cloud' }))
    expect(r.runner.availability({ task: 'generate', languages: ['de'] })).toEqual({ state: 'unavailable', reason: 'not-supported' })
  })

  it('stays unknown for an engine that itself says unknown', () => {
    const r = rig()
    r.device.set({ state: 'unknown' })
    expect(r.runner.availability({ task: 'generate', languages: ['de'] })).toEqual({ state: 'unknown' })
  })

  it('is logged once when it starts failing and once when it answers again', () => {
    const r = rig()
    const ask = (): unknown => r.runner.availability({ task: 'generate', languages: ['de'] })
    ask()
    r.device.breakStatus(true)
    ask()
    ask()
    r.device.breakStatus(false)
    ask()
    ask()
    expect(r.messages()).toEqual(['ai-engine engine=device-model status=failed', 'ai-engine engine=device-model status=answering'])
  })
})

describe('a one-at-a-time engine is taken until the engine itself has answered', () => {
  it('answers busy after a cancel until the engine settles, while the cancelled run is over at once', async () => {
    const r = rig()
    const first = r.runner.generate(PROMPT)
    first.cancel()
    expect(await first.result).toEqual({ status: 'cancelled' })
    expect(await r.runner.generate(PROMPT).result).toEqual({ status: 'busy' })
    expect(r.device.runs.total()).toBe(1)
    r.device.runs.generate[0]?.finish({ status: 'cancelled' })
    await flush()
    r.runner.generate(PROMPT)
    expect(r.device.runs.total()).toBe(2)
    // An engine that answers `cancelled` after a cancel did as it was told: nothing was dropped.
    expect(r.messages().filter((message) => message.startsWith('ai-run-event'))).toEqual([])
  })

  it('keeps it when the cancel throws, logs the failed cancel and the result it dropped', async () => {
    const r = rig({ device: fakeDeviceEngine('device-model', deviceReady(), { translator: false, cancelThrows: true }) })
    const first = r.runner.generate(SECRET_PROMPT)
    expect(() => first.cancel()).not.toThrow()
    expect(await first.result).toEqual({ status: 'cancelled' })
    expect(await r.runner.generate(PROMPT).result).toEqual({ status: 'busy' })
    r.device.runs.generate[0]?.finish({ status: 'done', value: { text: SECRET, truncated: false } })
    await flush()
    r.runner.generate(PROMPT)
    expect(r.device.runs.total()).toBe(2)
    expect(r.messages().filter((message) => message.startsWith('ai-run-event'))).toEqual([
      'ai-run-event verb=generate engine=device-model reach=device event=cancel-failed',
      'ai-run-event verb=generate engine=device-model reach=device event=late-result-dropped late=done',
    ])
    expect(JSON.stringify(r.log.lines)).not.toContain(SECRET)
  })

  it('frees it when the engine rejects after the cancel', async () => {
    const r = rig()
    r.runner.generate(PROMPT).cancel()
    r.device.runs.generate[0]?.reject()
    await flush()
    r.runner.generate(PROMPT)
    expect(r.device.runs.total()).toBe(2)
  })
})
