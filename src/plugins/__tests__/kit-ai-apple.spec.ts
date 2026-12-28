import { describe, expect, it, vi } from 'vitest'
import { createAppleModelEngine, createAppleTranslatorEngine, loadAppleAiNative } from '../kit-ai-apple.js'
import { createAiEngineReader, type AiEngine, type AiEngineChatRequest, type AiEngineReading, type AiEngineTextRequest } from '../kit-ai-engine.js'
import { createAiRunner } from '../kit-ai-run.js'
import { createAiEngineSlots } from '../kit-ai-slots.js'
import { fakeAiTimers } from './kit-ai-fake-timers.js'
import { NO_CHAT_CONSENT, fakeAiLog } from './kit-ai-fakes.js'
import { fakeAppleNative, flush, MODEL_AVAILABLE, TRANSLATOR_AVAILABLE, type FakeAppleNative } from './kit-ai-apple-native-fake.js'

interface Schema {
  readonly type: 'object'
  readonly properties: Readonly<Record<string, unknown>>
}
const SCHEMA: Schema = { type: 'object', properties: { room: { type: 'string', enum: ['Kitchen', 'Meeting'] } } }
const ASK: AiEngineTextRequest = { instructions: null, prompt: 'Wo ist Alice', languages: ['de'], maxOutputChars: 50, reach: 'device' }
const ABSENT = { state: 'unavailable', reason: 'not-supported' }
const RUN_ABSENT = { status: 'unavailable', reason: 'not-supported' }

/** One read by a reader that has seen nothing before. */
const readAiEngine = (engine: AiEngine<Schema>): AiEngineReading => createAiEngineReader().read(engine)

/** A model engine whose first status read answered `available`. */
async function readyModel(fake: FakeAppleNative = fakeAppleNative()) {
  fake.answer('modelStatus', MODEL_AVAILABLE)
  const engine = createAppleModelEngine<Schema>(fake.native)
  await flush()
  return { fake, engine, model: engine.model! }
}
async function readyTranslator(fake: FakeAppleNative = fakeAppleNative()) {
  fake.answer('translatorStatus', TRANSLATOR_AVAILABLE)
  const engine = createAppleTranslatorEngine<Schema>(fake.native)
  await flush()
  return { fake, engine, translator: engine.translator! }
}
const idOf = (fake: FakeAppleNative, fn = 'runModel'): unknown => fake.of(fn).at(-1)?.args[0]

describe('loading the Apple native module', () => {
  it('is null when the module is missing from the binary', () => {
    // What `requireOptionalNativeModule` answers on a binary without it.
    expect(loadAppleAiNative(() => null)).toBeNull()
    expect(loadAppleAiNative(() => undefined)).toBeNull()
  })

  it('is null when loading throws', () => {
    expect(
      loadAppleAiNative(() => {
        throw new Error('Cannot find native module')
      }),
    ).toBeNull()
  })

  it('is the module when there is one', () => {
    const fake = fakeAppleNative()
    expect(loadAppleAiNative(() => fake.native)).toBe(fake.native)
  })

  it('is null in this test runtime, which has no native side, and the engines then answer not-supported', () => {
    const native = loadAppleAiNative()
    expect(native).toBeNull()
    expect(createAppleTranslatorEngine<Schema>(native).status()).toEqual(ABSENT)
  })
})

describe('an Apple engine without its native module', () => {
  it('answers not-supported at once, serves no task and never throws', () => {
    const model = createAppleModelEngine<Schema>(null)
    const translator = createAppleTranslatorEngine<Schema>(null)
    expect(model.status()).toEqual(ABSENT)
    expect(translator.status()).toEqual(ABSENT)
    expect(model.model).toBeNull()
    expect(translator.translator).toBeNull()
    expect(readAiEngine(model)).toEqual({ snapshot: { id: 'device-model', place: 'device', tasks: [], status: ABSENT }, failed: false })
  })

  it('refreshes, subscribes and disposes without a module', async () => {
    const model = createAppleModelEngine<Schema>(null)
    await expect(model.refresh()).resolves.toBeUndefined()
    model.subscribe(() => undefined)()
    model.dispose()
    expect(model.status()).toEqual(ABSENT)
  })

  it('treats a module of another protocol version as no module: version 1 has no chat', async () => {
    const fake = fakeAppleNative([], 1)
    fake.answer('modelStatus', MODEL_AVAILABLE)
    const model = createAppleModelEngine<Schema>(fake.native)
    await flush()
    expect(model.status()).toEqual(ABSENT)
    expect(model.model).toBeNull()
    expect(fake.calls).toEqual([])
  })

  it('answers not-supported when the binary has the module without the status function', async () => {
    const model = createAppleModelEngine<Schema>(fakeAppleNative(['modelStatus']).native)
    const translator = createAppleTranslatorEngine<Schema>(fakeAppleNative(['translatorStatus']).native)
    await flush()
    expect(model.status()).toEqual(ABSENT)
    expect(translator.status()).toEqual(ABSENT)
  })

  it('answers a run not-supported when the binary lacks the run function', async () => {
    const { model } = await readyModel(fakeAppleNative(['runModel']))
    await expect(model.generate(ASK).result).resolves.toEqual(RUN_ABSENT)
    await expect(model.stream({ ...ASK, onText: () => undefined }).result).resolves.toEqual(RUN_ABSENT)
    await expect(model.structured({ ...ASK, schema: SCHEMA }).result).resolves.toEqual(RUN_ABSENT)
    const { translator } = await readyTranslator(fakeAppleNative(['translate']))
    await expect(translator.translate({ texts: ['Buongiorno'], from: 'it', to: 'de', context: null, reach: 'device' }).result).resolves.toEqual(RUN_ABSENT)
  })
})

describe('a chat on the Apple model', () => {
  const CHAT: AiEngineChatRequest = {
    instructions: 'Kurz',
    turns: [
      { role: 'person', text: 'Wo ist Alice', images: [] },
      { role: 'assistant', text: 'Hier', images: [] },
      { role: 'person', text: 'Und jetzt', images: [] },
    ],
    languages: ['de'],
    maxOutputChars: 5,
    reach: 'device',
    agreed: null,
    model: null,
    conversation: null,
    ext: null,
    onLine: null,
    onText: () => undefined,
    onHeard: () => undefined,
  }

  it('hands the whole conversation over as turns, and gives the text so far, cut, until the end', async () => {
    const { fake, engine } = await readyModel()
    const seen: string[] = []
    const run = engine.chat!.chat({ ...CHAT, onText: (text) => void seen.push(text) })
    expect(fake.of('runModel')[0]!.args[1]).toEqual({
      verb: 'chat',
      instructions: 'Kurz',
      maxOutputChars: 5,
      turns: [
        { role: 'person', text: 'Wo ist Alice' },
        { role: 'assistant', text: 'Hier' },
        { role: 'person', text: 'Und jetzt' },
      ],
    })
    const runId = idOf(fake)
    fake.emit('onRunText', { runId, text: 'Im' })
    fake.emit('onRunText', { runId, text: 'Im Garten' })
    fake.of('runModel')[0]!.resolve({ status: 'done', text: 'Im Ga', truncated: true })
    expect(await run.result).toEqual({ status: 'done', value: { text: 'Im Ga', truncated: true } })
    fake.emit('onRunText', { runId, text: 'mehr' })
    expect(seen).toEqual(['Im', 'Im Ga'])
  })

  it('keeps too-long and a refusal apart, and passes a stop on', async () => {
    const { fake, engine } = await readyModel()
    const ended = async (code: string) => {
      const run = engine.chat!.chat(CHAT)
      fake.of('runModel').at(-1)!.resolve({ status: 'failed', code })
      return run.result
    }
    expect(await ended('too-long')).toMatchObject({ status: 'too-long', limits: { contextTokens: 4096 } })
    expect(await ended('refused-guardrail')).toEqual({ status: 'refused', by: 'guardrail' })
    engine.chat!.chat(CHAT).cancel()
    expect(fake.of('cancelRun')[0]!.args[0]).toBe(idOf(fake))
  })

  it('never drops a photo in silence: a turn with one is an error and nothing is sent', async () => {
    const { fake, engine } = await readyModel()
    const turns = [{ role: 'person', text: 'Was ist das', images: ['photo-1'] }] as const
    await expect(engine.chat!.chat({ ...CHAT, turns }).result).resolves.toEqual({ status: 'error' })
    expect(fake.of('runModel')).toEqual([])
  })

  it('is absent without the module or its run function', async () => {
    expect(createAppleModelEngine<Schema>(null).chat).toBeNull()
    expect(createAppleTranslatorEngine<Schema>(fakeAppleNative().native).chat).toBeNull()
    const { engine } = await readyModel(fakeAppleNative(['runModel']))
    await expect(engine.chat!.chat(CHAT).result).resolves.toEqual(RUN_ABSENT)
  })
})

describe('the status of an Apple engine', () => {
  it('is unknown until the system answered, never unavailable', async () => {
    const fake = fakeAppleNative()
    const engine = createAppleModelEngine<Schema>(fake.native)
    expect(engine.status()).toEqual({ state: 'unknown' })
    fake.of('modelStatus')[0]!.resolve(MODEL_AVAILABLE)
    await flush()
    expect(engine.status().state).toBe('ready')
    expect(readAiEngine(engine).failed).toBe(false)
    // No `chat-images`: the module never takes photos, and says so before its status is known.
    expect(readAiEngine(engine).snapshot.tasks).toEqual(['generate', 'chat'])
  })

  it('is unknown when the read rejects or answers something that is not a status, also after a good answer', async () => {
    const fake = fakeAppleNative()
    const engine = createAppleModelEngine<Schema>(fake.native)
    fake.of('modelStatus')[0]!.resolve({ state: 'available', languages: 'de' })
    await flush()
    expect(engine.status()).toEqual({ state: 'unknown' })

    const second = engine.refresh()
    fake.of('modelStatus')[1]!.resolve(MODEL_AVAILABLE)
    await second
    expect(engine.status().state).toBe('ready')

    const third = engine.refresh()
    fake.of('modelStatus')[2]!.reject(new Error('Alice is in the Kitchen'))
    await third
    expect(engine.status()).toEqual({ state: 'unknown' })
  })

  it('reads again when the system says it may have changed, and tells its listeners once per change', async () => {
    const { fake, engine } = await readyModel()
    const heard = vi.fn()
    const stop = engine.subscribe(heard)
    fake.answer('modelStatus', { state: 'setting-off' })
    fake.emit('onStatusMayHaveChanged', {})
    await flush()
    expect(engine.status()).toEqual({ state: 'unavailable', reason: 'system-setting-off' })
    expect(heard).toHaveBeenCalledTimes(1)

    fake.emit('onStatusMayHaveChanged', {})
    await flush()
    expect(heard).toHaveBeenCalledTimes(1)

    stop()
    fake.answer('modelStatus', MODEL_AVAILABLE)
    fake.emit('onStatusMayHaveChanged', {})
    await flush()
    expect(engine.status().state).toBe('ready')
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('keeps the answer of the LATEST read when two overlap', async () => {
    const fake = fakeAppleNative()
    const engine = createAppleModelEngine<Schema>(fake.native)
    const second = engine.refresh()
    const [older, newer] = fake.of('modelStatus')
    newer!.resolve(MODEL_AVAILABLE)
    await second
    older!.resolve({ state: 'setting-off' })
    await flush()
    expect(engine.status().state).toBe('ready')
  })

  it('stops listening to the system on dispose and keeps its last status', async () => {
    const { fake, engine } = await readyModel()
    expect(fake.listeners('onStatusMayHaveChanged')).toBe(1)
    engine.dispose()
    expect(fake.listeners('onStatusMayHaveChanged')).toBe(0)
    expect(fake.listeners('onRunText')).toBe(0)
    expect(engine.status().state).toBe('ready')
  })

  it('reads the translator languages with their state', async () => {
    const { engine } = await readyTranslator()
    const status = engine.status()
    expect(status.state === 'ready' ? status.languages : null).toEqual([
      { tag: 'it', state: 'ready' },
      { tag: 'de', state: 'ready' },
      { tag: 'fr', state: 'missing' },
    ])
    expect(readAiEngine(engine).snapshot.tasks).toEqual(['translate'])
  })

  it.each(['refused-guardrail', 'refused-model', 'too-long', 'busy', 'error', 'invalid-output', 'cancelled'])(
    'is not changed, and not read again, by a run that failed with %s',
    async (code) => {
      const { fake, engine, model } = await readyModel()
      const before = engine.status()
      const reads = fake.of('modelStatus').length
      const run = model.generate(ASK)
      fake.of('runModel')[0]!.resolve({ status: 'failed', code })
      await run.result
      await flush()
      expect(engine.status()).toBe(before)
      expect(fake.of('modelStatus').length).toBe(reads)
    },
  )

  it('is read again from the SYSTEM after a failure about the engine; the failure itself is not the status', async () => {
    const { fake, engine, model } = await readyModel()
    const run = model.generate(ASK)
    fake.of('runModel')[0]!.resolve({ status: 'failed', code: 'assets-unavailable' })
    await expect(run.result).resolves.toEqual({ status: 'error' })
    await flush()
    // The system still says available: so does the engine.
    expect(fake.of('modelStatus').length).toBe(2)
    expect(engine.status().state).toBe('ready')
  })
})

describe('a run of the Apple model', () => {
  it('sends the verb, the prompt, the instructions and the limit, and nothing else', async () => {
    const { fake, model } = await readyModel()
    void model.generate({ ...ASK, instructions: 'Kurz antworten' })
    expect(fake.of('runModel')[0]!.args[1]).toEqual({ verb: 'generate', prompt: 'Wo ist Alice', instructions: 'Kurz antworten', maxOutputChars: 50 })
    expect(typeof idOf(fake)).toBe('string')
  })

  it('gives every run its own id', async () => {
    const { fake, model } = await readyModel()
    void model.generate(ASK)
    void model.generate(ASK)
    const [first, second] = fake.of('runModel').map((call) => call.args[0])
    expect(first).not.toBe(second)
  })

  it('answers the text', async () => {
    const { fake, model } = await readyModel()
    const run = model.generate(ASK)
    fake.of('runModel')[0]!.resolve({ status: 'done', text: 'In der Küche', truncated: false })
    await expect(run.result).resolves.toEqual({ status: 'done', value: { text: 'In der Küche', truncated: false } })
  })

  it('cuts an answer longer than the run allowed', async () => {
    const { fake, model } = await readyModel()
    const run = model.generate({ ...ASK, maxOutputChars: 5 })
    fake.of('runModel')[0]!.resolve({ status: 'done', text: 'In der Küche', truncated: false })
    await expect(run.result).resolves.toEqual({ status: 'done', value: { text: 'In de', truncated: true } })
  })

  it('answers too-long with the limits of the status the run started with, also when the status moved meanwhile', async () => {
    const { fake, engine, model } = await readyModel()
    const run = model.generate(ASK)
    // The system now reports another context while the run is going.
    fake.answer('modelStatus', { ...MODEL_AVAILABLE, contextTokens: 8192, maxInputChars: 12288, maxOutputChars: 12288 })
    await engine.refresh()
    const moved = engine.status()
    expect(moved.state === 'ready' && moved.limits.contextTokens).toBe(8192)
    fake.of('runModel')[0]!.resolve({ status: 'failed', code: 'too-long' })
    await expect(run.result).resolves.toEqual({ status: 'too-long', limits: { contextTokens: 4096, maxInputChars: 6144, maxOutputChars: 6144, maxBatch: 1 } })
  })

  it('is an error, not a too-long with later limits, for a run started before the status answered', async () => {
    const fake = fakeAppleNative()
    const engine = createAppleModelEngine<Schema>(fake.native)
    const run = engine.model!.generate(ASK)
    fake.of('modelStatus')[0]!.resolve(MODEL_AVAILABLE)
    await flush()
    expect(engine.status().state).toBe('ready')
    fake.of('runModel')[0]!.resolve({ status: 'failed', code: 'too-long' })
    await expect(run.result).resolves.toEqual({ status: 'error' })
  })

  it.each(['schema-refused', 'preparing', 'assets-unavailable', 'bad-request'])('answers a bare error for %s and names the reason in the log, never the prompt', async (code) => {
    const fake = fakeAppleNative()
    fake.answer('modelStatus', MODEL_AVAILABLE)
    const log = fakeAiLog()
    const engine = createAppleModelEngine<Schema>(fake.native, log.sink)
    await flush()
    const run = engine.model!.generate(ASK)
    fake.of('runModel')[0]!.resolve({ status: 'failed', code, message: 'Wo ist Alice' })
    await expect(run.result).resolves.toEqual({ status: 'error' })
    expect(log.lines).toEqual([{ message: `ai-apple-run engine=device-model reason=${code}`, data: { engine: 'device-model', reason: code } }])
    expect(JSON.stringify(log.lines)).not.toContain('Alice')
  })

  it('logs nothing for a failure the contract already names, nor for a word outside the list', async () => {
    const fake = fakeAppleNative()
    fake.answer('modelStatus', MODEL_AVAILABLE)
    const log = fakeAiLog()
    const engine = createAppleModelEngine<Schema>(fake.native, log.sink)
    await flush()
    for (const code of ['refused-guardrail', 'busy', 'cancelled', 'error', 'Wo ist Alice']) {
      const run = engine.model!.generate(ASK)
      fake.of('runModel').at(-1)!.resolve({ status: 'failed', code })
      await run.result
    }
    expect(log.lines).toEqual([])
  })

  it('settles the run when the log sink throws', async () => {
    const fake = fakeAppleNative()
    fake.answer('modelStatus', MODEL_AVAILABLE)
    const engine = createAppleModelEngine<Schema>(fake.native, () => {
      throw new Error('sink')
    })
    await flush()
    const run = engine.model!.generate(ASK)
    fake.of('runModel')[0]!.resolve({ status: 'failed', code: 'schema-refused' })
    await expect(run.result).resolves.toEqual({ status: 'error' })
  })

  it.each([
    ['a rejection', (fake: FakeAppleNative) => fake.of('runModel')[0]!.reject(new Error('Wo ist Alice'))],
    ['nothing', (fake: FakeAppleNative) => fake.of('runModel')[0]!.resolve(undefined)],
    ['a text without its flag', (fake: FakeAppleNative) => fake.of('runModel')[0]!.resolve({ status: 'done', text: 'Gut' })],
    ['a failure with a message for a code', (fake: FakeAppleNative) => fake.of('runModel')[0]!.resolve({ status: 'failed', code: { message: 'Wo ist Alice' } })],
  ])('settles as a bare error on %s, with no text of the native side', async (_name, answer) => {
    const { fake, model } = await readyModel()
    const run = model.generate(ASK)
    answer(fake)
    const outcome = await run.result
    expect(outcome).toEqual({ status: 'error' })
  })

  it('is an error without a native call for a request that is not one', async () => {
    const { fake, model } = await readyModel()
    await expect(model.generate({ ...ASK, maxOutputChars: 0 }).result).resolves.toEqual({ status: 'error' })
    await expect(model.generate({ ...ASK, maxOutputChars: 1.5 }).result).resolves.toEqual({ status: 'error' })
    expect(fake.of('runModel')).toEqual([])
  })

  it('settles as an error when the native function throws instead of answering', async () => {
    const fake = fakeAppleNative()
    fake.answer('modelStatus', MODEL_AVAILABLE)
    const engine = createAppleModelEngine<Schema>({
      ...fake.native,
      runModel: () => {
        throw new Error('Wo ist Alice')
      },
    })
    await expect(engine.model!.generate(ASK).result).resolves.toEqual({ status: 'error' })
  })

  it('sends one cancel for the run, and settles with what the native side then answers', async () => {
    const { fake, model } = await readyModel()
    const run = model.generate(ASK)
    let settled = false
    void run.result.then(() => {
      settled = true
    })
    run.cancel()
    run.cancel()
    await flush()
    expect(fake.of('cancelRun').map((call) => call.args)).toEqual([[idOf(fake)]])
    // The engine is still taken: the result settles only when the native run does.
    expect(settled).toBe(false)
    fake.of('runModel')[0]!.resolve({ status: 'failed', code: 'cancelled' })
    await expect(run.result).resolves.toEqual({ status: 'cancelled' })
  })

  it('sends no cancel after the run ended, and survives a binary without cancel', async () => {
    const { fake, model } = await readyModel()
    const run = model.generate(ASK)
    fake.of('runModel')[0]!.resolve({ status: 'done', text: 'Gut', truncated: false })
    await run.result
    run.cancel()
    expect(fake.of('cancelRun')).toEqual([])

    const old = await readyModel(fakeAppleNative(['cancelRun']))
    const second = old.model.generate(ASK)
    expect(() => second.cancel()).not.toThrow()
    old.fake.of('runModel')[0]!.resolve({ status: 'done', text: 'Gut', truncated: false })
    await expect(second.result).resolves.toEqual({ status: 'done', value: { text: 'Gut', truncated: false } })
  })
})

describe('a stream of the Apple model', () => {
  it('delivers the text so far of ITS run only, cut at the limit, and nothing after the end', async () => {
    const { fake, model } = await readyModel()
    const heard: string[] = []
    const other: string[] = []
    const run = model.stream({ ...ASK, maxOutputChars: 6, onText: (text) => heard.push(text) })
    const first = idOf(fake)
    const second = model.stream({ ...ASK, onText: (text) => other.push(text) })
    fake.emit('onRunText', { runId: first, text: 'In' })
    fake.emit('onRunText', { runId: 'someone-else', text: 'Alice' })
    fake.emit('onRunText', { runId: first, text: 'In der Küche' })
    fake.emit('onRunText', { runId: 7, text: 'Alice' })
    fake.emit('onRunText', 'Alice')
    expect(heard).toEqual(['In', 'In der'])
    expect(other).toEqual([])

    fake.of('runModel')[0]!.resolve({ status: 'done', text: 'In der Küche', truncated: false })
    await expect(run.result).resolves.toEqual({ status: 'done', value: { text: 'In der', truncated: true } })
    fake.emit('onRunText', { runId: first, text: 'late' })
    expect(heard).toEqual(['In', 'In der'])
    second.cancel()
  })

  it('keeps running when the listener of the app throws', async () => {
    const { fake, model } = await readyModel()
    const run = model.stream({
      ...ASK,
      onText: () => {
        throw new Error('listener')
      },
    })
    expect(() => fake.emit('onRunText', { runId: idOf(fake), text: 'In' })).not.toThrow()
    fake.of('runModel')[0]!.resolve({ status: 'done', text: 'In', truncated: false })
    await expect(run.result).resolves.toEqual({ status: 'done', value: { text: 'In', truncated: false } })
  })
})

describe('a structured run of the Apple model', () => {
  it('sends the schema as JSON text and answers the parsed value', async () => {
    const { fake, model } = await readyModel()
    const run = model.structured({ ...ASK, schema: SCHEMA })
    expect(fake.of('runModel')[0]!.args[1]).toEqual({ verb: 'structured', prompt: 'Wo ist Alice', instructions: null, maxOutputChars: 50, schemaJson: JSON.stringify(SCHEMA) })
    fake.of('runModel')[0]!.resolve({ status: 'done', json: '{"room":"Kitchen"}' })
    await expect(run.result).resolves.toEqual({ status: 'done', value: { value: { room: 'Kitchen' } } })
  })

  it('answers invalid-output for an answer that is not JSON', async () => {
    const { fake, model } = await readyModel()
    const run = model.structured({ ...ASK, schema: SCHEMA })
    fake.of('runModel')[0]!.resolve({ status: 'done', json: '{"room":' })
    await expect(run.result).resolves.toEqual({ status: 'invalid-output' })
  })

  it('answers an error when the native side refuses the schema: the run is not retried without it', async () => {
    const { fake, model } = await readyModel()
    const run = model.structured({ ...ASK, schema: SCHEMA })
    fake.of('runModel')[0]!.resolve({ status: 'failed', code: 'schema-refused' })
    await expect(run.result).resolves.toEqual({ status: 'error' })
    expect(fake.of('runModel').length).toBe(1)
  })

  it('is an error without a native call for a schema that cannot cross the bridge', async () => {
    const fake = fakeAppleNative()
    fake.answer('modelStatus', MODEL_AVAILABLE)
    const engine = createAppleModelEngine<unknown>(fake.native)
    const cyclic: Record<string, unknown> = {}
    cyclic['self'] = cyclic
    for (const schema of [null, 'object', ['object'], cyclic, { n: 1n }]) {
      await expect(engine.model!.structured({ ...ASK, schema }).result).resolves.toEqual({ status: 'error' })
    }
    expect(fake.of('runModel')).toEqual([])
  })
})

describe('a translation of the Apple engine', () => {
  const ASK_T = { texts: ['Buongiorno', 'Grazie'], from: 'it', to: 'de', context: 'a room name', reach: 'device' } as const

  it('sends the texts and the pair, not the context, and answers them in order', async () => {
    const { fake, translator } = await readyTranslator()
    const run = translator.translate(ASK_T)
    expect(fake.of('translate')[0]!.args[1]).toEqual({ texts: ['Buongiorno', 'Grazie'], from: 'it', to: 'de' })
    fake.of('translate')[0]!.resolve({ status: 'done', texts: ['Guten Morgen', 'Danke'] })
    await expect(run.result).resolves.toEqual({ status: 'done', value: { texts: ['Guten Morgen', 'Danke'], engine: 'translator' } })
  })

  it('answers nothing of a batch that came back with a different count', async () => {
    const { fake, translator } = await readyTranslator()
    const run = translator.translate(ASK_T)
    fake.of('translate')[0]!.resolve({ status: 'done', texts: ['Guten Morgen'] })
    await expect(run.result).resolves.toEqual({ status: 'error' })
  })

  it('answers language-missing for a pair that is not on the device, and asks the SYSTEM for the status again', async () => {
    const { fake, engine, translator } = await readyTranslator()
    const before = engine.status()
    const reads = fake.of('translatorStatus').length
    const run = translator.translate({ ...ASK_T, to: 'fr' })
    fake.of('translate')[0]!.resolve({ status: 'failed', code: 'language-missing' })
    await expect(run.result).resolves.toEqual({ status: 'unavailable', reason: 'language-missing' })
    await flush()
    expect(fake.of('translatorStatus').length).toBe(reads + 1)
    // The system answered the same list: the status is the same, the failed run wrote nothing into it.
    expect(engine.status()).toBe(before)
  })

  it('cancels by the id of its run', async () => {
    const { fake, translator } = await readyTranslator()
    const run = translator.translate(ASK_T)
    run.cancel()
    expect(fake.of('cancelRun').map((call) => call.args)).toEqual([[idOf(fake, 'translate')]])
    fake.of('translate')[0]!.resolve({ status: 'failed', code: 'cancelled' })
    await expect(run.result).resolves.toEqual({ status: 'cancelled' })
  })
})

describe('the Apple model behind the real runner', () => {
  async function shell() {
    const { fake, engine } = await readyModel()
    const engines: readonly AiEngine<Schema>[] = [engine]
    const time = fakeAiTimers()
    const runner = createAiRunner<Schema>({
      engines,
      settings: () => ({ enabled: true, engineChoice: 'automatic', consent: { loaded: true, granted: ['device'] } }),
      chatConsent: NO_CHAT_CONSENT,
      validate: (_schema, value) => typeof value === 'object' && value !== null,
      now: () => 1000,
      log: fakeAiLog().sink,
      timers: time.timers,
      slots: createAiEngineSlots(),
      reader: createAiEngineReader(),
    })
    return { fake, engine, runner, time }
  }
  const DE = { prompt: 'Wo ist Alice', languages: ['de'] }

  it('is chosen for a language it declares with a script and a region, and its answer reaches the app', async () => {
    const { fake, runner } = await shell()
    expect(runner.availability({ task: 'generate', languages: ['de'] }).state).toBe('available')
    const run = runner.generate(DE)
    await flush()
    fake.of('runModel')[0]!.resolve({ status: 'done', text: 'In der Küche', truncated: false })
    await expect(run.result).resolves.toEqual({ status: 'done', reach: 'device', text: 'In der Küche', truncated: false })

    const refused = runner.generate(DE)
    await flush()
    fake.of('runModel')[1]!.resolve({ status: 'failed', code: 'refused-guardrail' })
    await expect(refused.result).resolves.toEqual({ status: 'refused', by: 'guardrail' })
    // A refused text does not make the device engine look gone.
    expect(runner.availability({ task: 'generate', languages: ['de'] }).state).toBe('available')
  })

  it('stays unknown, not unavailable, when a later read of the system fails', async () => {
    const { fake, engine, runner } = await shell()
    expect(runner.availability({ task: 'generate', languages: ['de'] }).state).toBe('available')
    fake.answer('modelStatus', 'not a status')
    await engine.refresh()
    expect(runner.availability({ task: 'generate', languages: ['de'] }).state).toBe('unknown')
  })

  it('frees the one model when the native run settles after a cancel, without waiting for the bound', async () => {
    const { fake, runner, time } = await shell()
    const run = runner.generate(DE)
    await flush()
    run.cancel()
    await expect(run.result).resolves.toEqual({ status: 'cancelled' })
    expect(fake.of('cancelRun').length).toBe(1)

    // The native run has not settled: the model is still taken.
    await expect(runner.generate(DE).result).resolves.toEqual({ status: 'busy' })

    fake.of('runModel')[0]!.resolve({ status: 'failed', code: 'cancelled' })
    await flush()
    const next = runner.generate(DE)
    await flush()
    expect(fake.of('runModel').length).toBe(2)
    fake.of('runModel')[1]!.resolve({ status: 'done', text: 'Gut', truncated: false })
    await expect(next.result).resolves.toEqual({ status: 'done', reach: 'device', text: 'Gut', truncated: false })
    // No bound had to fire for that.
    time.advance(0)
    expect(time.pending()).toBe(0)
  })
})
