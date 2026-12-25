/** The hub as an engine of the shell (planning#1520): when it calls, what it says, and how a run ends. */
import { describe, expect, it } from 'vitest'

import { AI_HUB_ORPHANS_KEPT, AI_HUB_STATUS_ATTEMPTS, AI_HUB_STATUS_FRESH_MS, AI_HUB_STATUS_RETRY_MS, AI_HUB_STATUS_TIMEOUT_MS } from '../kit-ai-hub-engine.js'
import { AI_HUB_BOUNDS } from '../kit-ai-hub-wire.js'
import { field } from '../kit-ai-parse.js'
import { flush, pretend } from './kit-ai-fakes.js'
import { BROKEN, NEVER_SENT, SOCKET_CLOSED, UNREADABLE_ANSWER, CLIENT, FORBIDDEN, HUB_LIMITS, NO_PROCEDURE, NO_PROVIDER, OTHER_CLIENT, hubAvailable, hubRig, textRequest, translateRequest } from './kit-ai-hub-fakes.js'

const UNREACHABLE = { state: 'unavailable', reason: 'hub-unreachable' }
const DONE_TEXT = { status: 'done', reach: 'hub-local', result: { kind: 'text', text: 'An answer', truncated: false } }
const SCHEMA = { type: 'object', properties: { title: { type: 'string', maxLength: 40 } } }

describe('before it is started', () => {
  it('calls nothing and answers unknown, whatever the link says and whatever is asked', async () => {
    const rig = hubRig()
    rig.link.set({ client: CLIENT, connected: true, person: 'person-a' })
    expect(rig.engine.status()).toEqual({ state: 'unknown' })
    expect(await rig.engine.model?.generate(textRequest()).result).toEqual({ status: 'unavailable', reason: 'hub-unreachable' })
    expect(await rig.engine.model?.stream({ ...textRequest(), onText: () => undefined }).result).toEqual({ status: 'unavailable', reason: 'hub-unreachable' })
    expect(await rig.engine.model?.structured({ ...textRequest(), schema: pretend(SCHEMA) }).result).toEqual({ status: 'unavailable', reason: 'hub-unreachable' })
    expect(await rig.engine.translator?.translate(translateRequest()).result).toEqual({ status: 'unavailable', reason: 'hub-unreachable' })
    rig.pass(AI_HUB_STATUS_FRESH_MS * 2)
    expect(rig.hub.availability).toHaveLength(0)
    expect(rig.hub.runs()).toBe(0)
    expect(rig.time.armed()).toBe(0)
  })

  it('is quiet again once disposed', async () => {
    const rig = hubRig()
    await rig.ready()
    rig.engine.dispose()
    expect(rig.engine.status()).toEqual({ state: 'unknown' })
    expect(await rig.engine.model?.generate(textRequest()).result).toEqual({ status: 'unavailable', reason: 'hub-unreachable' })
    rig.link.set({ client: OTHER_CLIENT, connected: true, person: 'person-a' })
    rig.pass(AI_HUB_STATUS_FRESH_MS * 2)
    expect(rig.hub.availability).toHaveLength(1)
    expect(rig.hub.runs()).toBe(0)
    expect(rig.time.pending()).toBe(0)
  })
})

describe('the status', () => {
  it('is unreachable without a client or a connection, with no call', () => {
    const rig = hubRig()
    rig.start()
    expect(rig.engine.status()).toEqual(UNREACHABLE)
    rig.link.set({ client: CLIENT, connected: false, person: 'person-a' })
    expect(rig.engine.status()).toEqual(UNREACHABLE)
    expect(rig.hub.availability).toHaveLength(0)
  })

  it('is unknown while the first read is out, then what the hub answered', async () => {
    const rig = hubRig()
    rig.link.set({ client: CLIENT, connected: true, person: 'person-a' })
    rig.start()
    expect(rig.engine.status()).toEqual({ state: 'unknown' })
    expect(rig.hub.availability).toHaveLength(1)
    expect(rig.hub.availability[0]?.client).toBe(CLIENT)
    rig.hub.availability[0]?.answer(hubAvailable('hub-cloud'))
    await flush()
    expect(rig.engine.status()).toMatchObject({ state: 'ready', reach: 'hub-cloud', limits: HUB_LIMITS, oneRunAtATime: false })
    expect(rig.time.pending()).toBe(0)
  })

  it.each([
    ['no such procedure', NO_PROCEDURE, 'not-supported'],
    ['no provider of the capability', NO_PROVIDER, 'not-supported'],
    ['a refusal by role', FORBIDDEN, 'hub-not-permitted'],
  ])('%s is unavailable with the reason of the contract, and is not tried again by itself', async (_name, error, reason) => {
    const rig = hubRig()
    rig.link.set({ client: CLIENT, connected: true, person: 'person-a' })
    rig.start()
    rig.hub.availability[0]?.reject(error)
    await flush()
    expect(rig.engine.status()).toEqual({ state: 'unavailable', reason })
    expect(rig.time.pending()).toBe(0)
  })

  it('a client without the router is not supported', async () => {
    const rig = hubRig()
    await rig.ready(null)
    expect(rig.engine.status()).toEqual({ state: 'unavailable', reason: 'not-supported' })
  })

  it('an administrator who has not allowed an online service reads as not configured', async () => {
    const rig = hubRig()
    await rig.ready({ state: 'unavailable', reason: 'hub-not-configured' })
    expect(rig.engine.status()).toEqual({ state: 'unavailable', reason: 'hub-not-configured' })
  })

  it('a read that fails is unknown, tried again by itself, and unreachable after the last attempt', async () => {
    const rig = hubRig()
    await rig.ready()
    rig.link.set({ client: OTHER_CLIENT, connected: true, person: 'person-a' })
    for (let attempt = 1; attempt <= AI_HUB_STATUS_ATTEMPTS; attempt++) {
      expect(rig.hub.availability).toHaveLength(attempt + 1)
      expect(rig.engine.status()).toEqual({ state: 'unknown' })
      rig.hub.availability[attempt]?.reject(BROKEN)
      await flush()
      if (attempt < AI_HUB_STATUS_ATTEMPTS) rig.pass(AI_HUB_STATUS_RETRY_MS)
    }
    expect(rig.engine.status()).toEqual(UNREACHABLE)
    expect(rig.time.pending()).toBe(0)
    // Nothing polls a hub that does not answer: the next read waits to be asked for.
    rig.pass(AI_HUB_STATUS_RETRY_MS - 1)
    expect(rig.hub.availability).toHaveLength(AI_HUB_STATUS_ATTEMPTS + 1)
    rig.pass(1)
    expect(rig.hub.availability).toHaveLength(AI_HUB_STATUS_ATTEMPTS + 1)
    rig.engine.status()
    expect(rig.hub.availability).toHaveLength(AI_HUB_STATUS_ATTEMPTS + 2)
    rig.hub.availability[AI_HUB_STATUS_ATTEMPTS + 1]?.answer(hubAvailable())
    await flush()
    expect(rig.engine.status().state).toBe('ready')
  })

  it('a hub that never answers the read is bounded: every attempt ends at the timeout', () => {
    const rig = hubRig()
    rig.link.set({ client: CLIENT, connected: true, person: 'person-a' })
    rig.start()
    rig.pass(AI_HUB_STATUS_TIMEOUT_MS - 1)
    expect(rig.engine.status()).toEqual({ state: 'unknown' })
    rig.pass(1)
    for (let attempt = 1; attempt < AI_HUB_STATUS_ATTEMPTS; attempt++) {
      expect(rig.engine.status()).toEqual({ state: 'unknown' })
      rig.pass(AI_HUB_STATUS_RETRY_MS)
      rig.pass(AI_HUB_STATUS_TIMEOUT_MS)
    }
    expect(rig.hub.availability).toHaveLength(AI_HUB_STATUS_ATTEMPTS)
    expect(rig.engine.status()).toEqual(UNREACHABLE)
    // An answer that arrives after its bound is not believed.
    rig.hub.availability[0]?.answer(hubAvailable())
    expect(rig.engine.status()).toEqual(UNREACHABLE)
  })

  it('an answer that is not the hub’s is a failed read, never "not configured"', async () => {
    const rig = hubRig()
    await rig.ready({ state: 'available', reach: 'somewhere' })
    expect(rig.engine.status()).toEqual({ state: 'unknown' })
  })

  it('reads again for another hub, another person and a new connection, and drops what it knew', async () => {
    const rig = hubRig()
    await rig.ready()
    expect(rig.engine.status().state).toBe('ready')
    const before = rig.told()
    rig.link.set({ client: CLIENT, connected: true, person: 'person-b' })
    expect(rig.told()).toBeGreaterThan(before)
    expect(rig.engine.status()).toEqual({ state: 'unknown' })
    expect(rig.hub.availability).toHaveLength(2)
    // The answer for the person who left is dropped.
    rig.link.set({ client: OTHER_CLIENT, connected: true, person: 'person-b' })
    rig.hub.availability[1]?.answer(hubAvailable('hub-cloud'))
    await flush()
    expect(rig.engine.status()).toEqual({ state: 'unknown' })
    expect(rig.hub.availability[2]?.client).toBe(OTHER_CLIENT)
    rig.link.set({ client: OTHER_CLIENT, connected: false, person: 'person-b' })
    expect(rig.engine.status()).toEqual(UNREACHABLE)
    rig.link.set({ client: OTHER_CLIENT, connected: true, person: 'person-b' })
    expect(rig.hub.availability).toHaveLength(4)
  })

  it('is read again only when asked after it grew old', async () => {
    const rig = hubRig()
    await rig.ready()
    rig.pass(AI_HUB_STATUS_FRESH_MS - 1)
    rig.engine.status()
    expect(rig.hub.availability).toHaveLength(1)
    rig.pass(1)
    expect(rig.hub.availability).toHaveLength(1)
    expect(rig.engine.status().state).toBe('ready')
    expect(rig.hub.availability).toHaveLength(2)
  })

  it('tells its listener when the answer arrives, and writes one line of closed words', async () => {
    const rig = hubRig()
    await rig.ready()
    // Once when the owner said the hub is in use, once when the answer arrived.
    expect(rig.told()).toBe(2)
    expect(rig.log.lines).toEqual([{ message: 'ai-hub-status status=hub-local read=answered', data: { status: 'hub-local', read: 'answered' } }])
  })
})

describe('a run', () => {
  it('generate carries the id, the accepted reach and the request, and nothing else', async () => {
    const rig = hubRig()
    await rig.ready()
    const run = rig.engine.model?.generate(textRequest({ instructions: 'Be brief', maxOutputChars: 40.9 }))
    expect(rig.hub.generate).toHaveLength(1)
    expect(rig.hub.generate[0]?.client).toBe(CLIENT)
    expect(rig.hub.generate[0]?.input).toEqual({ requestId: 'run-1', acceptedReach: 'hub-local', prompt: 'A short question', languages: ['en'], instructions: 'Be brief', maxOutputChars: 40 })
    rig.hub.generate[0]?.answer(DONE_TEXT)
    expect(await run?.result).toEqual({ status: 'done', value: { text: 'An answer', truncated: false } })
  })

  it('stream is one generate, and structured sends the schema of the closed subset', async () => {
    const rig = hubRig()
    await rig.ready()
    const stream = rig.engine.model?.stream({ ...textRequest(), onText: () => undefined })
    const structured = rig.engine.model?.structured({ ...textRequest({ reach: 'hub-cloud' }), schema: pretend(SCHEMA) })
    expect(rig.hub.generate.map((call) => call.input)).toEqual([
      { requestId: 'run-1', acceptedReach: 'hub-local', prompt: 'A short question', languages: ['en'], maxOutputChars: 40 },
      { requestId: 'run-2', acceptedReach: 'hub-cloud', prompt: 'A short question', languages: ['en'], maxOutputChars: 40, schema: SCHEMA },
    ])
    rig.hub.generate[0]?.answer(DONE_TEXT)
    rig.hub.generate[1]?.answer({ status: 'done', reach: 'hub-cloud', result: { kind: 'value', value: { title: 'An answer' } } })
    expect(await stream?.result).toEqual({ status: 'done', value: { text: 'An answer', truncated: false } })
    expect(await structured?.result).toEqual({ status: 'done', value: { value: { title: 'An answer' } } })
  })

  it('a schema outside the subset is an error and nothing is sent', async () => {
    const rig = hubRig()
    await rig.ready()
    const outside = { type: 'object', properties: { title: { type: 'string', pattern: '^a' } } }
    expect(await rig.engine.model?.structured({ ...textRequest(), schema: pretend(outside) }).result).toEqual({ status: 'error' })
    expect(rig.hub.runs()).toBe(0)
  })

  it('translate carries the texts, the pair and the context', async () => {
    const rig = hubRig()
    await rig.ready()
    const run = rig.engine.translator?.translate(translateRequest({ context: 'The first of two' }))
    expect(rig.hub.translate[0]?.input).toEqual({ requestId: 'run-1', acceptedReach: 'hub-local', texts: ['first', 'second'], from: 'en', to: 'it', context: 'The first of two' })
    rig.hub.translate[0]?.answer({ status: 'done', reach: 'hub-local', texts: ['primo', 'secondo'], engine: 'model' })
    expect(await run?.result).toEqual({ status: 'done', value: { texts: ['primo', 'secondo'], engine: 'model' } })
    const short = rig.engine.translator?.translate(translateRequest())
    expect(rig.hub.translate[1]?.input).toEqual({ requestId: 'run-2', acceptedReach: 'hub-local', texts: ['first', 'second'], from: 'en', to: 'it' })
    rig.hub.translate[1]?.answer({ status: 'done', reach: 'hub-local', texts: ['primo'], engine: 'model' })
    expect(await short?.result).toEqual({ status: 'error' })
  })

  it('a text the person kept on the device is never sent', async () => {
    const rig = hubRig()
    await rig.ready()
    expect(await rig.engine.model?.generate(textRequest({ reach: 'device' })).result).toEqual({ status: 'error' })
    expect(await rig.engine.translator?.translate(translateRequest({ reach: 'device' })).result).toEqual({ status: 'error' })
    expect(rig.hub.runs()).toBe(0)
  })

  it('without a connection is unreachable and nothing is sent', async () => {
    const rig = hubRig()
    await rig.ready()
    rig.link.set({ client: CLIENT, connected: false, person: 'person-a' })
    expect(await rig.engine.model?.generate(textRequest()).result).toEqual({ status: 'unavailable', reason: 'hub-unreachable' })
    expect(await rig.engine.translator?.translate(translateRequest()).result).toEqual({ status: 'unavailable', reason: 'hub-unreachable' })
    expect(rig.hub.runs()).toBe(0)
  })

  it('without an id is an error and nothing is sent', async () => {
    const rig = hubRig({ ids: [] })
    await rig.ready()
    expect(await rig.engine.model?.generate(textRequest()).result).toEqual({ status: 'error' })
    expect(rig.hub.runs()).toBe(0)
  })

  it.each([
    ['a refusal by role', FORBIDDEN, { status: 'unavailable', reason: 'hub-not-permitted' }],
    ['a hub without the capability', NO_PROVIDER, { status: 'unavailable', reason: 'not-supported' }],
    ['a call that broke', BROKEN, { status: 'error' }],
  ])('%s is a value, never a throw', async (_name, error, outcome) => {
    const rig = hubRig()
    await rig.ready()
    const run = rig.engine.model?.generate(textRequest())
    rig.hub.generate[0]?.reject(error)
    expect(await run?.result).toEqual(outcome)
    const translation = rig.engine.translator?.translate(translateRequest())
    rig.hub.translate[0]?.reject(error)
    expect(await translation?.result).toEqual(outcome)
  })

  it('a call the socket dropped is unreachable while the link still says connected, and is never sent again', async () => {
    const rig = hubRig()
    await rig.ready()
    const run = rig.engine.model?.generate(textRequest())
    // The transport's order: the call in flight is failed first, the connection state follows.
    rig.hub.generate[0]?.reject(SOCKET_CLOSED)
    expect(await run?.result).toEqual({ status: 'unavailable', reason: 'hub-unreachable' })
    expect(rig.hub.cancels).toEqual([])
    rig.link.set({ client: CLIENT, connected: false, person: 'person-a' })
    expect(rig.hub.cancels).toEqual([])
    rig.link.set({ client: CLIENT, connected: true, person: 'person-a' })
    await flush()
    // Told when the connection is there again; it does not wait for a read to be answered.
    expect(rig.hub.cancels).toEqual(['run-1'])
    rig.hub.availability.at(-1)?.answer(hubAvailable())
    await flush()
    expect(rig.hub.cancels).toEqual(['run-1'])
    expect(rig.hub.generate).toHaveLength(1)
    // Told once: a later read does not repeat it.
    rig.pass(AI_HUB_STATUS_FRESH_MS)
    rig.engine.status()
    rig.hub.availability.at(-1)?.answer(hubAvailable())
    await flush()
    expect(rig.hub.cancels).toEqual(['run-1'])
  })

  it('a dropped run is stopped on a connection that never changed state, by the read its failure causes', async () => {
    const rig = hubRig()
    await rig.ready()
    const run = rig.engine.translator?.translate(translateRequest())
    rig.hub.translate[0]?.reject(SOCKET_CLOSED)
    expect(await run?.result).toEqual({ status: 'unavailable', reason: 'hub-unreachable' })
    await flush()
    rig.hub.availability.at(-1)?.answer(hubAvailable())
    await flush()
    expect(rig.hub.cancels).toEqual(['run-1'])
    expect(rig.hub.translate).toHaveLength(1)
  })

  it('a run that was never sent is unreachable and leaves nothing to stop on the hub', async () => {
    const rig = hubRig()
    await rig.ready()
    const run = rig.engine.model?.generate(textRequest())
    rig.hub.generate[0]?.reject(NEVER_SENT)
    expect(await run?.result).toEqual({ status: 'unavailable', reason: 'hub-unreachable' })
    rig.link.set({ client: CLIENT, connected: false, person: 'person-a' })
    rig.link.set({ client: CLIENT, connected: true, person: 'person-a' })
    rig.hub.availability.at(-1)?.answer(hubAvailable())
    await flush()
    expect(rig.hub.cancels).toEqual([])
    expect(rig.hub.generate).toHaveLength(1)
  })

  it('a dropped run of one person is not stopped in the name of another', async () => {
    const rig = hubRig()
    await rig.ready()
    const run = rig.engine.model?.generate(textRequest())
    rig.hub.generate[0]?.reject(SOCKET_CLOSED)
    await run?.result
    rig.link.set({ client: CLIENT, connected: true, person: 'person-b' })
    rig.hub.availability.at(-1)?.answer(hubAvailable())
    await flush()
    rig.link.set({ client: CLIENT, connected: true, person: 'person-a' })
    rig.hub.availability.at(-1)?.answer(hubAvailable())
    await flush()
    expect(rig.hub.cancels).toEqual([])
  })

  it('keeps a bounded number of dropped runs', async () => {
    const ids = Array.from({ length: AI_HUB_ORPHANS_KEPT + 2 }, (_, index) => `run-${index + 1}`)
    const rig = hubRig({ ids })
    await rig.ready()
    for (const [index] of ids.entries()) {
      const run = rig.engine.model?.generate(textRequest())
      rig.hub.generate[index]?.reject(SOCKET_CLOSED)
      await run?.result
    }
    rig.link.set({ client: CLIENT, connected: false, person: 'person-a' })
    rig.link.set({ client: CLIENT, connected: true, person: 'person-a' })
    rig.hub.availability.at(-1)?.answer(hubAvailable())
    await flush()
    expect(rig.hub.cancels).toEqual(ids.slice(2))
  })

  it('an error the hub answered is not a dropped connection', async () => {
    const rig = hubRig()
    await rig.ready()
    const run = rig.engine.model?.generate(textRequest())
    rig.hub.generate[0]?.reject(BROKEN)
    expect(await run?.result).toEqual({ status: 'error' })
    rig.pass(AI_HUB_STATUS_FRESH_MS)
    rig.engine.status()
    rig.hub.availability.at(-1)?.answer(hubAvailable())
    await flush()
    expect(rig.hub.cancels).toEqual([])
  })

  it('cancel ends the run at once, tells the hub that id once, and a late answer changes nothing', async () => {
    const rig = hubRig()
    await rig.ready()
    const first = rig.engine.model?.generate(textRequest())
    const second = rig.engine.translator?.translate(translateRequest())
    second?.cancel()
    second?.cancel()
    expect(await second?.result).toEqual({ status: 'cancelled' })
    expect(rig.hub.cancels).toEqual(['run-2'])
    rig.hub.translate[0]?.answer({ status: 'done', reach: 'hub-local', texts: ['primo', 'secondo'], engine: 'model' })
    await flush()
    expect(await second?.result).toEqual({ status: 'cancelled' })
    // A run that ended by itself is not cancelled on the hub.
    rig.hub.generate[0]?.answer(DONE_TEXT)
    await first?.result
    first?.cancel()
    expect(rig.hub.cancels).toEqual(['run-2'])
  })

  it('a hub whose reach grew asks for consent, the run sent nothing further, and the status is read again', async () => {
    const rig = hubRig()
    await rig.ready()
    const run = rig.engine.model?.generate(textRequest())
    rig.hub.generate[0]?.answer({ status: 'consent-needed', reach: 'hub-cloud' })
    expect(await run?.result).toEqual({ status: 'consent-needed', reach: 'hub-cloud' })
    expect(rig.hub.generate).toHaveLength(1)
    expect(rig.hub.availability).toHaveLength(2)
    // Until that read answers the status is the one that was read: a run never writes it.
    expect(rig.engine.status()).toMatchObject({ state: 'ready', reach: 'hub-local' })
    rig.hub.availability[1]?.answer(hubAvailable('hub-cloud'))
    await flush()
    expect(rig.engine.status()).toMatchObject({ state: 'ready', reach: 'hub-cloud' })
  })

  it('an ordinary failure reads nothing again', async () => {
    const rig = hubRig()
    await rig.ready()
    const run = rig.engine.model?.generate(textRequest())
    rig.hub.generate[0]?.answer({ status: 'busy' })
    expect(await run?.result).toEqual({ status: 'busy' })
    expect(rig.hub.availability).toHaveLength(1)
  })

  it('writes no line for a run: not the prompt, the answer, the id or the error', async () => {
    const rig = hubRig()
    await rig.ready()
    const run = rig.engine.model?.generate(textRequest({ instructions: 'Be brief' }))
    rig.hub.generate[0]?.answer(DONE_TEXT)
    await run?.result
    const failed = rig.engine.translator?.translate(translateRequest())
    rig.hub.translate[0]?.reject(new Error('first second could not be translated'))
    await failed?.result
    const cancelled = rig.engine.model?.generate(textRequest())
    cancelled?.cancel()
    await cancelled?.result
    expect(rig.log.lines).toHaveLength(1)
    const written = JSON.stringify(rig.log.lines)
    for (const secret of ['A short question', 'Be brief', 'An answer', 'first', 'run-1', 'could not']) expect(written, secret).not.toContain(secret)
  })
})

describe('what the hub would refuse by its shape is answered here, with no call', () => {
  /** The bound that was passed, in place of the policy's figure for the same thing. */
  const over = (passed: Partial<typeof HUB_LIMITS>): unknown => ({ status: 'too-long', limits: { ...HUB_LIMITS, ...passed } })
  const NO_LANGUAGE = { status: 'unavailable', reason: 'language-not-supported' }

  it('instructions or a prompt over the hub’s fixed bound are too long', async () => {
    const rig = hubRig()
    await rig.ready()
    const instructions = 'i'.repeat(AI_HUB_BOUNDS.instructionsChars + 1)
    const instructionsBound = over({ maxInputChars: AI_HUB_BOUNDS.instructionsChars })
    expect(HUB_LIMITS.maxInputChars).not.toBe(AI_HUB_BOUNDS.instructionsChars)
    expect(await rig.engine.model?.generate(textRequest({ instructions })).result).toEqual(instructionsBound)
    expect(await rig.engine.model?.stream({ ...textRequest({ instructions }), onText: () => undefined }).result).toEqual(instructionsBound)
    expect(await rig.engine.model?.structured({ ...textRequest({ instructions }), schema: pretend(SCHEMA) }).result).toEqual(instructionsBound)
    expect(await rig.engine.model?.generate(textRequest({ prompt: 'p'.repeat(AI_HUB_BOUNDS.promptChars + 1) })).result).toEqual(over({ maxInputChars: AI_HUB_BOUNDS.promptChars }))
    expect(rig.hub.runs()).toBe(0)
    // At the bound it is sent.
    rig.engine.model?.generate(textRequest({ instructions: 'i'.repeat(AI_HUB_BOUNDS.instructionsChars) }))
    expect(rig.hub.generate).toHaveLength(1)
  })

  it('a language tag the hub cannot read is a language it does not support', async () => {
    const rig = hubRig()
    await rig.ready()
    expect(await rig.engine.model?.generate(textRequest({ languages: ['en', 'english'] })).result).toEqual(NO_LANGUAGE)
    expect(await rig.engine.translator?.translate(translateRequest({ from: 'en_US' })).result).toEqual(NO_LANGUAGE)
    expect(await rig.engine.translator?.translate(translateRequest({ to: '' })).result).toEqual(NO_LANGUAGE)
    await flush()
    expect(rig.hub.runs()).toBe(0)
    // A refusal made here says nothing new about the hub: it is not read again.
    expect(rig.hub.availability).toHaveLength(1)
    rig.engine.translator?.translate(translateRequest({ from: 'pt-BR', to: 'zh-Hant-TW' }))
    expect(rig.hub.translate).toHaveLength(1)
  })

  it('a translation over the hub’s bounds is too long', async () => {
    const rig = hubRig()
    await rig.ready()
    expect(await rig.engine.translator?.translate(translateRequest({ context: 'c'.repeat(AI_HUB_BOUNDS.contextChars + 1) })).result).toEqual(over({ maxInputChars: AI_HUB_BOUNDS.contextChars }))
    expect(await rig.engine.translator?.translate(translateRequest({ texts: ['t'.repeat(AI_HUB_BOUNDS.textChars + 1)] })).result).toEqual(over({ maxInputChars: AI_HUB_BOUNDS.textChars }))
    // Too many texts names the count, and leaves the length as the policy has it.
    expect(await rig.engine.translator?.translate(translateRequest({ texts: Array.from({ length: AI_HUB_BOUNDS.texts + 1 }, () => 'a') })).result).toEqual(over({ maxBatch: AI_HUB_BOUNDS.texts }))
    expect(rig.hub.runs()).toBe(0)
  })

  it('an empty text is not sent and comes back empty at its place', async () => {
    const rig = hubRig()
    await rig.ready()
    const run = rig.engine.translator?.translate(translateRequest({ texts: ['', 'first', '', 'second'] }))
    expect(field(rig.hub.translate[0]?.input, 'texts')).toEqual(['first', 'second'])
    rig.hub.translate[0]?.answer({ status: 'done', reach: 'hub-local', texts: ['primo', 'secondo'], engine: 'model' })
    expect(await run?.result).toEqual({ status: 'done', value: { texts: ['', 'primo', '', 'secondo'], engine: 'model' } })
  })

  it('one translation per text SENT, or an error', async () => {
    const rig = hubRig()
    await rig.ready()
    const run = rig.engine.translator?.translate(translateRequest({ texts: ['', 'first'] }))
    rig.hub.translate[0]?.answer({ status: 'done', reach: 'hub-local', texts: ['', 'primo'], engine: 'model' })
    expect(await run?.result).toEqual({ status: 'error' })
  })

  it('nothing but empty texts is done without a call', async () => {
    const rig = hubRig()
    await rig.ready()
    expect(await rig.engine.translator?.translate(translateRequest({ texts: ['', ''] })).result).toEqual({ status: 'done', value: { texts: ['', ''], engine: 'model' } })
    expect(await rig.engine.translator?.translate(translateRequest({ texts: [] })).result).toEqual({ status: 'done', value: { texts: [], engine: 'model' } })
    expect(rig.hub.runs()).toBe(0)
    // Not for a text that must stay on the device, and not without a hub.
    expect(await rig.engine.translator?.translate(translateRequest({ texts: [''], reach: pretend('device') })).result).toEqual({ status: 'error' })
  })
})

describe('a hub the person’s choice does not use', () => {
  it('is asked nothing until the owner says a run may go there', async () => {
    const rig = hubRig()
    rig.link.set({ client: CLIENT, connected: true, person: 'person-a' })
    rig.engine.subscribe(() => undefined)
    // Not `unknown`: no answer is on its way.
    expect(rig.engine.status()).toEqual({ state: 'not-in-use' })
    rig.link.set({ client: OTHER_CLIENT, connected: true, person: 'person-a' })
    rig.pass(AI_HUB_STATUS_FRESH_MS * 2)
    expect(rig.engine.status()).toEqual({ state: 'not-in-use' })
    expect(await rig.engine.model?.generate(textRequest()).result).toEqual({ status: 'unavailable', reason: 'hub-unreachable' })
    expect(rig.hub.availability).toHaveLength(0)
    expect(rig.hub.runs()).toBe(0)
    expect(rig.time.armed()).toBe(0)
    rig.engine.want(true)
    expect(rig.hub.availability).toHaveLength(1)
  })

  it('stops being asked the moment the choice excludes it, and forgets what it knew', async () => {
    const rig = hubRig()
    await rig.ready()
    const told = rig.told()
    rig.engine.want(false)
    expect(rig.told()).toBe(told + 1)
    expect(rig.engine.status()).toEqual({ state: 'not-in-use' })
    rig.pass(AI_HUB_STATUS_FRESH_MS * 2)
    rig.engine.status()
    rig.link.set({ client: OTHER_CLIENT, connected: true, person: 'person-a' })
    expect(rig.hub.availability).toHaveLength(1)
    expect(rig.time.pending()).toBe(0)
    rig.engine.want(true)
    rig.engine.want(true)
    expect(rig.hub.availability).toHaveLength(2)
  })

  it('a failed read is not tried again once the choice excludes the hub', async () => {
    const rig = hubRig()
    await rig.ready()
    rig.pass(AI_HUB_STATUS_FRESH_MS)
    rig.engine.status()
    rig.hub.availability[1]?.reject(BROKEN)
    await flush()
    rig.engine.want(false)
    rig.pass(AI_HUB_STATUS_RETRY_MS)
    expect(rig.hub.availability).toHaveLength(2)
  })
})

describe('a run that is on the hub when the choice turns away from it', () => {
  it('is cancelled at once, the hub is told to stop it once, and nothing else is called', async () => {
    const rig = hubRig()
    await rig.ready()
    const text = rig.engine.model?.generate(textRequest())
    const turned = rig.engine.translator?.translate(translateRequest())
    rig.engine.want(false)
    expect(await text?.result).toEqual({ status: 'cancelled' })
    expect(await turned?.result).toEqual({ status: 'cancelled' })
    expect(rig.hub.cancels).toEqual(['run-1', 'run-2'])
    // Its own cancel, and the hub's late answer, change nothing and call nothing.
    text?.cancel()
    rig.hub.generate[0]?.answer(DONE_TEXT)
    rig.hub.translate[0]?.reject(SOCKET_CLOSED)
    await flush()
    rig.pass(AI_HUB_STATUS_FRESH_MS * 2)
    rig.engine.status()
    rig.link.set({ client: CLIENT, connected: false, person: 'person-a' })
    rig.link.set({ client: CLIENT, connected: true, person: 'person-a' })
    await flush()
    expect(rig.hub.cancels).toEqual(['run-1', 'run-2'])
    expect(rig.hub.availability).toHaveLength(1)
    expect(rig.hub.runs()).toBe(2)
    expect(rig.time.pending()).toBe(0)
  })

  it('with the connection down, is stopped once when it is back, without the hub being in use again', async () => {
    const rig = hubRig()
    await rig.ready()
    const run = rig.engine.model?.generate(textRequest())
    rig.link.set({ client: CLIENT, connected: false, person: 'person-a' })
    rig.engine.want(false)
    expect(await run?.result).toEqual({ status: 'cancelled' })
    expect(rig.hub.cancels).toEqual([])
    rig.hub.generate[0]?.reject(SOCKET_CLOSED)
    await flush()
    rig.link.set({ client: CLIENT, connected: true, person: 'person-a' })
    await flush()
    expect(rig.hub.cancels).toEqual(['run-1'])
    rig.link.set({ client: CLIENT, connected: false, person: 'person-a' })
    rig.link.set({ client: CLIENT, connected: true, person: 'person-a' })
    await flush()
    expect(rig.hub.cancels).toEqual(['run-1'])
    // Still not asked what it offers, and not in use.
    expect(rig.hub.availability).toHaveLength(1)
    expect(rig.engine.status()).toEqual({ state: 'not-in-use' })
  })

  it('a cancel that did not reach the hub is told again when the connection is back, and not for another person', async () => {
    const rig = hubRig()
    await rig.ready()
    const first = rig.engine.model?.generate(textRequest())
    const second = rig.engine.model?.generate(textRequest())
    rig.hub.loseCancels(true)
    rig.engine.want(false)
    await first?.result
    await second?.result
    await flush()
    expect(rig.hub.cancels).toEqual(['run-1', 'run-2'])
    rig.hub.loseCancels(false)
    rig.link.set({ client: CLIENT, connected: false, person: 'person-a' })
    rig.link.set({ client: CLIENT, connected: true, person: 'person-a' })
    await flush()
    expect(rig.hub.cancels).toEqual(['run-1', 'run-2', 'run-1', 'run-2'])
    rig.link.set({ client: CLIENT, connected: true, person: 'person-b' })
    rig.link.set({ client: CLIENT, connected: true, person: 'person-a' })
    await flush()
    expect(rig.hub.cancels).toHaveLength(4)
  })

  it('an answer this side could not read is an error, and no run is left to stop', async () => {
    const rig = hubRig()
    await rig.ready()
    const run = rig.engine.model?.generate(textRequest())
    rig.hub.generate[0]?.reject(UNREADABLE_ANSWER)
    expect(await run?.result).toEqual({ status: 'error' })
    rig.link.set({ client: CLIENT, connected: false, person: 'person-a' })
    rig.link.set({ client: CLIENT, connected: true, person: 'person-a' })
    await flush()
    expect(rig.hub.cancels).toEqual([])
  })
})

describe('a hub without the capability', () => {
  it('is asked once for a link, however often and however late the status is read', async () => {
    const rig = hubRig()
    await rig.ready()
    rig.hub.availability.length = 0
    rig.link.set({ client: OTHER_CLIENT, connected: true, person: 'person-a' })
    rig.hub.availability[0]?.reject(NO_PROCEDURE)
    await flush()
    for (let round = 0; round < 5; round++) {
      rig.pass(AI_HUB_STATUS_FRESH_MS * 2)
      expect(rig.engine.status()).toEqual({ state: 'unavailable', reason: 'not-supported' })
    }
    expect(rig.hub.availability).toHaveLength(1)
    // A hub gains the capability by restarting: the new connection is asked.
    rig.link.set({ client: OTHER_CLIENT, connected: false, person: 'person-a' })
    rig.link.set({ client: OTHER_CLIENT, connected: true, person: 'person-a' })
    expect(rig.hub.availability).toHaveLength(2)
  })
})
