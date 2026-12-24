/**
 * Where the device's system model reads a schema differently from the hub's closed subset (planning#1520): an
 * `enum` that repeats a value, and the length of a string outside the basic plane.
 */
import { AiSchema, toJsonSchema, validateAgainstAiSchema } from '@dominevo/types/client'
import type { AiSchema as AiSchemaShape } from '@dominevo/types'
import { describe, expect, it } from 'vitest'

import { cutToSchema, withDistinctEnumValues } from '../kit-ai-schema-device.js'

const REPEATED: AiSchemaShape = {
  type: 'object',
  properties: {
    room: { type: 'enum', values: ['Kitchen', 'Meeting', 'Kitchen'] },
    tags: { type: 'array', items: { type: 'enum', values: ['a', 'a', 'b'] }, maxItems: 3 },
    where: { type: 'object', properties: { floor: { type: 'enum', values: ['one', 'one'] }, name: { type: 'string', maxLength: 4 } } },
    rows: { type: 'array', items: { type: 'object', properties: { kind: { type: 'enum', values: ['x', 'y', 'x'] }, note: { type: 'string', maxLength: 3 } } } },
    title: { type: 'string', maxLength: 4 },
    count: { type: 'integer', minimum: 0, maximum: 5 },
  },
}
/** Two UTF-16 units, one Unicode scalar. */
const WIDE = '\u{1F600}'

describe('an enum that names a value twice', () => {
  it('is of the subset, so the hub takes it as the app wrote it', () => {
    expect(AiSchema.safeParse(REPEATED).success).toBe(true)
  })

  it('names each value once in the document the device is handed, at every depth and in the first order', () => {
    const document = JSON.stringify(toJsonSchema(withDistinctEnumValues(REPEATED)))
    expect(document).toContain('"enum":["Kitchen","Meeting"]')
    expect(document).toContain('"enum":["a","b"]')
    expect(document).toContain('"enum":["one"]')
    expect(document).toContain('"enum":["x","y"]')
    // The document as it was before: the repeats the device refuses.
    expect(JSON.stringify(toJsonSchema(REPEATED))).toContain('"enum":["Kitchen","Meeting","Kitchen"]')
  })

  it('changes nothing else, and not the schema it was given', () => {
    const before = JSON.stringify(REPEATED)
    const made = withDistinctEnumValues(REPEATED)
    expect(JSON.stringify(REPEATED)).toBe(before)
    expect(AiSchema.safeParse(made).success).toBe(true)
    expect(made.properties['title']).toEqual({ type: 'string', maxLength: 4 })
    expect(made.properties['count']).toEqual({ type: 'integer', minimum: 0, maximum: 5 })
  })
})

describe('a string the device counted in scalars', () => {
  const answer = {
    room: 'Kitchen',
    tags: ['a'],
    where: { floor: 'one', name: WIDE.repeat(4) },
    rows: [{ kind: 'x', note: WIDE.repeat(3) }],
    title: WIDE.repeat(4),
    count: 2,
  }

  it('is over the bound as the hub counts it', () => {
    expect(validateAgainstAiSchema(answer, REPEATED).ok).toBe(false)
  })

  it('is cut to the bound, never through a character, and then fits', () => {
    const cut = cutToSchema(REPEATED, answer)
    expect(cut).toEqual({ ...answer, where: { floor: 'one', name: WIDE.repeat(2) }, rows: [{ kind: 'x', note: WIDE }], title: WIDE.repeat(2) })
    expect(validateAgainstAiSchema(cut, REPEATED).ok).toBe(true)
  })

  it('leaves a string within its bound, and everything that is not a bounded string, as it came', () => {
    const fits = { ...answer, where: { floor: 'one', name: 'Hall' }, rows: [], title: 'Hall' }
    expect(cutToSchema(REPEATED, fits)).toEqual(fits)
    // What does not fit the schema in another way is not repaired: the validator still refuses it.
    const wrong = { room: 'Attic', title: 7, extra: 'x'.repeat(9), constructor: 'kept', rows: 'none' }
    expect(cutToSchema(REPEATED, wrong)).toEqual(wrong)
    expect(cutToSchema(REPEATED, 'a text')).toBe('a text')
    expect(cutToSchema(REPEATED, null)).toBeNull()
  })

  it('a string with no bound of its own is cut at the subset’s', () => {
    const open: AiSchemaShape = { type: 'object', properties: { text: { type: 'string' } } }
    const cut = cutToSchema(open, { text: 'x'.repeat(4001) })
    expect(validateAgainstAiSchema(cut, open).ok).toBe(true)
  })
})
