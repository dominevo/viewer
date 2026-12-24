/**
 * The hub seam's two words about a schema (planning#1520): what a structured answer is checked against on every
 * engine, and the document the device's model is handed in place of the hub's own vocabulary.
 */
import { describe, expect, it } from 'vitest'

import { createAppleModelEngine } from '../kit-ai-apple.js'
import type { AiEngineTextRequest } from '../kit-ai-engine.js'
import { AI_HUB_SEAM, type KitAiSchema } from '../kit-ai-hub.js'
import { field } from '../kit-ai-parse.js'
import { fakeAppleNative, MODEL_AVAILABLE } from './kit-ai-apple-native-fake.js'
import { flush, pretend } from './kit-ai-fakes.js'

const SCHEMA: KitAiSchema = { type: 'object', properties: { room: { type: 'enum', values: ['Kitchen', 'Meeting'] }, count: { type: 'integer', minimum: 0, maximum: 5 } } }
const DOCUMENT = {
  type: 'object',
  properties: { room: { type: 'string', enum: ['Kitchen', 'Meeting'] }, count: { type: 'integer', minimum: 0, maximum: 5 } },
  required: ['room', 'count'],
  additionalProperties: false,
}
/** Standard JSON Schema, which is not the subset: the hub would refuse it. */
const OUTSIDE = { type: 'object', properties: { room: { type: 'string', enum: ['Kitchen'] } } }
const ASK: AiEngineTextRequest = { instructions: null, prompt: 'A short question', languages: ['en'], maxOutputChars: 50, reach: 'device' }

describe('the hub seam', () => {
  it('is the hub engine, and making it called nothing', () => {
    expect(AI_HUB_SEAM.engine.id).toBe('hub')
    expect(AI_HUB_SEAM.engine.status()).toEqual({ state: 'unknown' })
  })

  it('checks an answer against the schema, whichever engine gave it', () => {
    expect(AI_HUB_SEAM.validate(SCHEMA, { room: 'Kitchen', count: 2 })).toBe(true)
    expect(AI_HUB_SEAM.validate(SCHEMA, { room: 'Attic', count: 2 })).toBe(false)
    expect(AI_HUB_SEAM.validate(SCHEMA, { room: 'Kitchen', count: 9 })).toBe(false)
    expect(AI_HUB_SEAM.validate(SCHEMA, { room: 'Kitchen' })).toBe(false)
    expect(AI_HUB_SEAM.validate(SCHEMA, 'Kitchen')).toBe(false)
  })

  it('a schema outside the subset validates nothing and has no document', () => {
    expect(AI_HUB_SEAM.validate(pretend(OUTSIDE), { room: 'Kitchen' })).toBe(false)
    expect(AI_HUB_SEAM.document(pretend(OUTSIDE))).toBeNull()
    expect(AI_HUB_SEAM.document(pretend(null))).toBeNull()
  })

  it('writes the schema as the standard document', () => {
    expect(AI_HUB_SEAM.document(SCHEMA)).toEqual(DOCUMENT)
  })
})

describe('the device model under the seam', () => {
  async function readyModel() {
    const fake = fakeAppleNative()
    fake.answer('modelStatus', MODEL_AVAILABLE)
    const engine = createAppleModelEngine<KitAiSchema>(fake.native, null, AI_HUB_SEAM.document, AI_HUB_SEAM.fit)
    await flush()
    return { fake, engine }
  }

  it('is handed the document, not the hub’s vocabulary it would refuse', async () => {
    const { fake, engine } = await readyModel()
    engine.model?.structured({ ...ASK, schema: SCHEMA })
    expect(fake.of('runModel')[0]?.args[1]).toEqual({ verb: 'structured', prompt: 'A short question', instructions: null, maxOutputChars: 50, schemaJson: JSON.stringify(DOCUMENT) })
  })

  it('is handed each value of an enum once: it refuses a schema that repeats one', async () => {
    const { fake, engine } = await readyModel()
    const repeated: KitAiSchema = { type: 'object', properties: { room: { type: 'enum', values: ['Kitchen', 'Meeting', 'Kitchen'] } } }
    engine.model?.structured({ ...ASK, schema: repeated })
    expect(field(fake.of('runModel')[0]?.args[1], 'schemaJson')).toBe(
      JSON.stringify({ type: 'object', properties: { room: { type: 'string', enum: ['Kitchen', 'Meeting'] } }, required: ['room'], additionalProperties: false }),
    )
    // The answer is checked against the schema as the app wrote it.
    expect(AI_HUB_SEAM.validate(repeated, { room: 'Meeting' })).toBe(true)
  })

  it('an answer whose string the system counted in scalars is cut to the schema’s bound and fits', async () => {
    const { fake, engine } = await readyModel()
    const schema: KitAiSchema = { type: 'object', properties: { title: { type: 'string', maxLength: 4 } } }
    const wide = '\u{1F600}'
    const run = engine.model?.structured({ ...ASK, schema })
    const runId = fake.of('runModel')[0]?.args[0]
    fake.of('runModel')[0]?.resolve({ status: 'done', json: JSON.stringify({ title: wide.repeat(4) }) })
    const outcome = await run?.result
    expect(typeof runId).toBe('string')
    expect(outcome).toEqual({ status: 'done', value: { value: { title: wide.repeat(2) } } })
    expect(AI_HUB_SEAM.validate(schema, field(field(outcome, 'value'), 'value'))).toBe(true)
  })

  it('a schema with no document is an error and the model is not run', async () => {
    const { fake, engine } = await readyModel()
    expect(await engine.model?.structured({ ...ASK, schema: pretend(OUTSIDE) }).result).toEqual({ status: 'error' })
    expect(fake.of('runModel')).toHaveLength(0)
  })
})
