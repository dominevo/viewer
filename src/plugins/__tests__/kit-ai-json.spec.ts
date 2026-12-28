import { describe, expect, it } from 'vitest'

import { AI_CHAT_EXT_BYTES, parseAiChatExt, parseAiJsonObject } from '../kit-ai-json.js'

class Named {
  readonly name = 'x'
}

describe('plain JSON', () => {
  it('is rebuilt: another object with the same content, without what JSON leaves out', () => {
    const value = { a: [1, 'b', null, { c: true }], d: undefined }
    const made = parseAiJsonObject(value)
    expect(made).toEqual({ a: [1, 'b', null, { c: true }] })
    expect(made).not.toBe(value)
    expect(Object.keys(made ?? {})).toEqual(['a'])
  })

  it('is refused as a whole when a part of it is not JSON', () => {
    const ring: Record<string, unknown> = {}
    ring.self = ring
    const parts: readonly unknown[] = [() => 1, new Named(), new Date(0), Number.NaN, Number.POSITIVE_INFINITY, Symbol('x'), 1n, ring, [undefined]]
    for (const part of parts) expect(parseAiJsonObject({ ok: 1, part })).toBeNull()
    for (const root of [null, undefined, 'a', 3, [], [{ a: 1 }]]) expect(parseAiJsonObject(root)).toBeNull()
  })

  it('what an app sends along is bounded in bytes, not in characters', () => {
    const room = AI_CHAT_EXT_BYTES - '{"t":""}'.length
    expect(parseAiChatExt({ t: 'a'.repeat(room) })).not.toBeNull()
    expect(parseAiChatExt({ t: 'a'.repeat(room + 1) })).toBeNull()
    expect(parseAiChatExt({ t: 'à'.repeat(room / 2 + 1) })).toBeNull()
  })
})
