import { describe, expect, it } from 'vitest'
import type { AiShellSettings } from '../kit-ai-choice.js'
import type { AiEngine } from '../kit-ai-engine.js'
import { createAiEngineSlots, createAiRunner, type AiEngineSlots, type AiRunner } from '../kit-ai-run.js'
import type { AiGenerateInput, AiTranslateInput } from '../kit-ai-types.js'
import {
  LIMITS,
  deviceReady,
  fakeAiLog,
  fakeDeviceEngine,
  fakeHubEngine,
  flush,
  hubReady,
  languages,
  type FakeAiLog,
  type FakeDeviceEngine,
  type FakeHubEngine,
  type FakeSchema,
} from './kit-ai-fakes.js'

const ALL_AGREED: AiShellSettings = { enabled: true, engineChoice: 'automatic', consent: { loaded: true, granted: ['hub-cloud'] } }
const PROMPT: AiGenerateInput = { prompt: 'Wie geht es dir', languages: ['de'] }
const OBJECT_SCHEMA: FakeSchema = { accepts: 'object' }

interface Rig {
  readonly runner: AiRunner<FakeSchema>
  readonly device: FakeDeviceEngine
  readonly translator: FakeDeviceEngine
  readonly hub: FakeHubEngine
  readonly log: FakeAiLog
  set(settings: AiShellSettings): void
  tick(ms: number): void
}

interface RigOptions {
  readonly device?: FakeDeviceEngine
  readonly hub?: FakeHubEngine
  readonly slots?: AiEngineSlots
  readonly settings?: AiShellSettings
}

function rig(options: RigOptions = {}): Rig {
  const device = options.device ?? fakeDeviceEngine('device-model', deviceReady(), { translator: false })
  const translator = fakeDeviceEngine('device-translator', deviceReady({ languages: languages('it', 'de') }), { model: false })
  const hub = options.hub ?? fakeHubEngine(hubReady())
  const log = fakeAiLog()
  let settings = options.settings ?? ALL_AGREED
  let now = 1000
  const engines: readonly AiEngine<FakeSchema>[] = [device.engine, translator.engine, hub.engine]
  const runner = createAiRunner<FakeSchema>({
    engines,
    settings: () => settings,
    validate: (schema, value) => schema.accepts === 'object' && typeof value === 'object' && value !== null,
    now: () => now,
    log: log.sink,
    ...(options.slots === undefined ? {} : { slots: options.slots }),
  })
  return {
    runner,
    device,
    translator,
    hub,
    log,
    set(next) {
      settings = next
    },
    tick(ms) {
      now += ms
    },
  }
}

describe('a run answers a value', () => {
  it('gives the text, whether it was cut, and the reach it ran at', async () => {
    const r = rig()
    const run = r.runner.generate(PROMPT)
    r.device.runs.generate[0]?.finish({ status: 'done', value: { text: 'Gut', truncated: false } })
    expect(await run.result).toEqual({ status: 'done', reach: 'device', text: 'Gut', truncated: false })
  })

  it('hands the engine the reach the person agreed to', () => {
    const r = rig({ device: fakeDeviceEngine('device-model', { state: 'unavailable', reason: 'device-not-eligible' }), hub: fakeHubEngine(hubReady('hub-cloud')) })
    r.runner.generate({ ...PROMPT, instructions: 'Kurz' })
    expect(r.hub.runs.generate[0]?.request).toMatchObject({ reach: 'hub-cloud', instructions: 'Kurz', prompt: PROMPT.prompt })
  })

  it.each(['throws on start', 'rejects'] as const)('answers error when the engine %s', async (how) => {
    const r = rig({ device: fakeDeviceEngine('device-model', deviceReady(), { throwsOnStart: how === 'throws on start' }) })
    const run = r.runner.generate(PROMPT)
    r.device.runs.generate[0]?.reject()
    expect(await run.result).toEqual({ status: 'error' })
  })

  it('answers the reason, not a run, when nothing can serve', async () => {
    const r = rig({ settings: { ...ALL_AGREED, enabled: false } })
    expect(await r.runner.generate(PROMPT).result).toEqual({ status: 'unavailable', reason: 'switched-off' })
    r.set({ ...ALL_AGREED, consent: { loaded: true, granted: [] } })
    expect(await r.runner.generate(PROMPT).result).toEqual({ status: 'consent-needed', reach: 'device' })
    r.set({ ...ALL_AGREED, consent: { loaded: false } })
    expect(await r.runner.generate(PROMPT).result).toEqual({ status: 'error' })
    expect(r.device.runs.total() + r.hub.runs.total()).toBe(0)
  })
})

describe('the engine is fixed before the run', () => {
  it.each([{ status: 'refused', by: 'guardrail' }, { status: 'refused', by: 'model' }, { status: 'error' }, { status: 'limit-reached', retryAfterMs: 500 }] as const)(
    'a device run that ends $status is never sent to the hub',
    async (failure) => {
      const r = rig()
      const run = r.runner.generate(PROMPT)
      r.device.runs.generate[0]?.finish(failure)
      expect(await run.result).toEqual(failure)
      await flush()
      expect(r.hub.runs.total()).toBe(0)
      expect(r.device.runs.total()).toBe(1)
    },
  )

  it('a device engine that breaks is not replaced by the hub either', async () => {
    const r = rig()
    const run = r.runner.structured({ ...PROMPT, schema: OBJECT_SCHEMA })
    r.device.runs.structured[0]?.reject()
    expect(await run.result).toEqual({ status: 'error' })
    await flush()
    expect(r.hub.runs.total()).toBe(0)
  })

  it('keeps the engine it started with when the device stops being available mid-run', async () => {
    const r = rig()
    const run = r.runner.generate(PROMPT)
    r.device.set({ state: 'unavailable', reason: 'system-setting-off' })
    r.device.runs.generate[0]?.finish({ status: 'error' })
    expect(await run.result).toEqual({ status: 'error' })
    expect(r.hub.runs.total()).toBe(0)
  })
})

describe('cancel', () => {
  it('settles as cancelled at once and stops the engine once, however often it is called', async () => {
    const r = rig()
    const run = r.runner.generate(PROMPT)
    run.cancel()
    run.cancel()
    expect(await run.result).toEqual({ status: 'cancelled' })
    run.cancel()
    expect(r.device.runs.generate[0]?.cancels()).toBe(1)
  })

  it('ignores a result that arrives after the cancel', async () => {
    const r = rig()
    const run = r.runner.generate(PROMPT)
    run.cancel()
    r.device.runs.generate[0]?.finish({ status: 'done', value: { text: 'zu spät', truncated: false } })
    await flush()
    expect(await run.result).toEqual({ status: 'cancelled' })
    expect(r.log.lines.map((line) => line.data.outcome)).toEqual(['cancelled'])
  })

  it('does nothing after the end', async () => {
    const r = rig()
    const run = r.runner.generate(PROMPT)
    r.device.runs.generate[0]?.finish({ status: 'done', value: { text: 'Gut', truncated: false } })
    await run.result
    run.cancel()
    expect(r.device.runs.generate[0]?.cancels()).toBe(0)
    expect(await run.result).toMatchObject({ status: 'done' })
  })

  it('cancelAll ends every run of this runner: the hook calls it on hide, background and unmount', async () => {
    const r = rig({ settings: { ...ALL_AGREED, engineChoice: 'hub' } })
    const first = r.runner.generate(PROMPT)
    const second = r.runner.translate({ texts: ['ciao'], from: 'it', to: 'de' })
    r.runner.cancelAll()
    expect(await Promise.all([first.result, second.result])).toEqual([{ status: 'cancelled' }, { status: 'cancelled' }])
    expect(r.hub.runs.generate[0]?.cancels()).toBe(1)
    expect(r.hub.runs.translate[0]?.cancels()).toBe(1)
    r.runner.cancelAll()
    expect(r.hub.runs.generate[0]?.cancels()).toBe(1)
  })

  it('survives an engine whose cancel throws', async () => {
    const base = fakeDeviceEngine('device-model', deviceReady())
    const model = base.engine.model
    const device: FakeDeviceEngine = {
      ...base,
      engine: {
        ...base.engine,
        model:
          model === null
            ? null
            : {
                ...model,
                generate: (request) => ({
                  result: model.generate(request).result,
                  cancel: () => {
                    throw new Error('cancel broke')
                  },
                }),
              },
      },
    }
    const r = rig({ device })
    const run = r.runner.generate(PROMPT)
    expect(() => run.cancel()).not.toThrow()
    expect(await run.result).toEqual({ status: 'cancelled' })
  })
})

describe('one run at a time', () => {
  it('answers busy for a second run on an engine that says so, and frees it at the end', async () => {
    const r = rig()
    const first = r.runner.generate(PROMPT)
    expect(await r.runner.generate(PROMPT).result).toEqual({ status: 'busy' })
    expect(r.device.runs.total()).toBe(1)
    r.device.runs.generate[0]?.finish({ status: 'done', value: { text: 'Gut', truncated: false } })
    await first.result
    r.runner.generate(PROMPT)
    expect(r.device.runs.total()).toBe(2)
  })

  it('frees the engine on cancel', async () => {
    const r = rig()
    r.runner.generate(PROMPT).cancel()
    r.runner.stream({ ...PROMPT, onText: () => undefined })
    expect(r.device.runs.stream).toHaveLength(1)
  })

  it('does not limit an engine that takes several', () => {
    const r = rig({ settings: { ...ALL_AGREED, engineChoice: 'hub' } })
    r.runner.generate(PROMPT)
    r.runner.generate(PROMPT)
    expect(r.hub.runs.generate).toHaveLength(2)
  })

  it('holds for the whole shell when two runners share the slots', async () => {
    const slots = createAiEngineSlots()
    const device = fakeDeviceEngine('device-model', deviceReady(), { translator: false })
    const one = rig({ device, slots })
    const two = rig({ device, slots })
    one.runner.generate(PROMPT)
    expect(await two.runner.generate(PROMPT).result).toEqual({ status: 'busy' })
  })
})

describe('limits', () => {
  it('answers too-long with the limits before the engine is called', async () => {
    const r = rig()
    const result = await r.runner.generate({ ...PROMPT, instructions: 'x'.repeat(60), prompt: 'y'.repeat(41) }).result
    expect(result).toEqual({ status: 'too-long', limits: LIMITS })
    expect(r.device.runs.total()).toBe(0)
    r.runner.generate({ ...PROMPT, instructions: 'x'.repeat(60), prompt: 'y'.repeat(40) })
    expect(r.device.runs.total()).toBe(1)
  })

  it('counts a translate batch and its characters', async () => {
    const r = rig()
    const pair = { from: 'it', to: 'de' } as const
    expect(await r.runner.translate({ ...pair, texts: ['a', 'b', 'c', 'd'] }).result).toEqual({ status: 'too-long', limits: LIMITS })
    expect(await r.runner.translate({ ...pair, texts: ['a'.repeat(60), 'b'.repeat(30)], context: 'c'.repeat(11) }).result).toEqual({ status: 'too-long', limits: LIMITS })
    expect(r.translator.runs.total()).toBe(0)
    r.runner.translate({ ...pair, texts: ['a', 'b', 'c'] })
    expect(r.translator.runs.translate[0]?.request).toMatchObject({ texts: ['a', 'b', 'c'], context: null, reach: 'device' })
  })

  it.each([
    [undefined, 50],
    [20, 20],
    [5000, 50],
    [0, 50],
    [-4, 50],
    [Number.NaN, 50],
    [12.9, 12],
  ] as const)('asks the engine for %s output characters as %s', (asked, sent) => {
    const r = rig()
    r.runner.generate(asked === undefined ? PROMPT : { ...PROMPT, maxOutputChars: asked })
    expect(r.device.runs.generate[0]?.request.maxOutputChars).toBe(sent)
  })

  it('cuts an answer that is longer than what was asked, and says so', async () => {
    const r = rig()
    const run = r.runner.generate({ ...PROMPT, maxOutputChars: 4 })
    r.device.runs.generate[0]?.finish({ status: 'done', value: { text: 'abcdefgh', truncated: false } })
    expect(await run.result).toEqual({ status: 'done', reach: 'device', text: 'abcd', truncated: true })
  })
})

describe('translate is all or nothing', () => {
  const input: AiTranslateInput = { texts: ['uno', 'due'], from: 'it', to: 'de' }

  it('gives every text and names what translated', async () => {
    const r = rig()
    const run = r.runner.translate(input)
    r.translator.runs.translate[0]?.finish({ status: 'done', value: { texts: ['eins', 'zwei'], engine: 'translator' } })
    expect(await run.result).toEqual({ status: 'done', reach: 'device', texts: ['eins', 'zwei'], engine: 'translator' })
  })

  it('gives nothing when the engine answers for fewer texts', async () => {
    const r = rig()
    const run = r.runner.translate(input)
    r.translator.runs.translate[0]?.finish({ status: 'done', value: { texts: ['eins'], engine: 'translator' } })
    expect(await run.result).toEqual({ status: 'error' })
  })
})

describe('structured', () => {
  it('gives a value the validator accepts and refuses one it does not', async () => {
    const r = rig()
    const good = r.runner.structured({ ...PROMPT, schema: OBJECT_SCHEMA })
    r.device.runs.structured[0]?.finish({ status: 'done', value: { value: { word: 'Haus' } } })
    expect(await good.result).toEqual({ status: 'done', reach: 'device', value: { word: 'Haus' } })
    const bad = r.runner.structured({ ...PROMPT, schema: OBJECT_SCHEMA })
    r.device.runs.structured[1]?.finish({ status: 'done', value: { value: 'Haus' } })
    expect(await bad.result).toEqual({ status: 'invalid-output' })
  })
})

describe('stream', () => {
  it('delivers the snapshots in order and none after the end', async () => {
    const r = rig()
    const seen: string[] = []
    const run = r.runner.stream({ ...PROMPT, onText: (text) => void seen.push(text) })
    const engineRun = r.device.runs.stream[0]
    engineRun?.request.onText('G')
    engineRun?.request.onText('Gu')
    engineRun?.finish({ status: 'done', value: { text: 'Gut', truncated: false } })
    expect(await run.result).toMatchObject({ status: 'done', text: 'Gut' })
    engineRun?.request.onText('Gut und dir')
    expect(seen).toEqual(['G', 'Gu', 'Gut'])
  })

  it('delivers the whole text as one piece from an engine that does not stream', async () => {
    const r = rig()
    const seen: string[] = []
    const run = r.runner.stream({ ...PROMPT, onText: (text) => void seen.push(text) })
    r.device.runs.stream[0]?.finish({ status: 'done', value: { text: 'Gut', truncated: false } })
    await run.result
    expect(seen).toEqual(['Gut'])
  })

  it('delivers nothing after a cancel, and a listener that throws does not end the run', async () => {
    const r = rig()
    const seen: string[] = []
    const run = r.runner.stream({
      ...PROMPT,
      onText: (text) => {
        seen.push(text)
        throw new Error('listener broke')
      },
    })
    const engineRun = r.device.runs.stream[0]
    expect(() => engineRun?.request.onText('G')).not.toThrow()
    run.cancel()
    engineRun?.request.onText('Gu')
    engineRun?.finish({ status: 'done', value: { text: 'Gut', truncated: false } })
    expect(await run.result).toEqual({ status: 'cancelled' })
    expect(seen).toEqual(['G'])
  })
})

describe('the log', () => {
  it('writes one line per run with lengths, and never a word of the text', async () => {
    const r = rig()
    const run = r.runner.generate({ instructions: 'Antworte kurz', prompt: 'Geheimnis', languages: ['de'] })
    r.tick(250)
    r.device.runs.generate[0]?.finish({ status: 'done', value: { text: 'Vertraulich', truncated: false } })
    await run.result
    expect(r.log.lines).toHaveLength(1)
    expect(r.log.lines[0]?.message).toBe('ai-run verb=generate engine=device-model reach=device outcome=done ms=250 inputChars=22 outputChars=11 batch=1')
    const written = JSON.stringify(r.log.lines)
    for (const secret of ['Antworte', 'Geheimnis', 'Vertraulich']) expect(written).not.toContain(secret)
  })

  it('says who refused and why nothing ran', async () => {
    const r = rig()
    const run = r.runner.generate(PROMPT)
    r.device.runs.generate[0]?.finish({ status: 'refused', by: 'guardrail' })
    await run.result
    r.set({ ...ALL_AGREED, enabled: false })
    await r.runner.translate({ texts: ['uno', 'due'], from: 'it', to: 'de' }).result
    expect(r.log.lines.map((line) => line.message)).toEqual([
      'ai-run verb=generate engine=device-model reach=device outcome=refused detail=guardrail ms=0 inputChars=15 outputChars=0 batch=1',
      'ai-run verb=translate outcome=unavailable detail=switched-off ms=0 inputChars=6 outputChars=0 batch=2',
    ])
  })
})
