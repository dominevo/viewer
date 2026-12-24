import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script
import { nativeStrings, parityProblems, swiftString } from '../generate-native-strings.mjs'

describe('the native strings generator', () => {
  it('escapes backslash, quote and every control character in a Swift literal', () => {
    expect(swiftString('a"b\\c')).toBe('"a\\"b\\\\c"')
    expect(swiftString('l1\nl2\r\tx')).toBe('"l1\\nl2\\r\\tx"')
    expect(swiftString('\u0000\u001b\u007f')).toBe('"\\u{0}\\u{1B}\\u{7F}"')
    expect(swiftString('Non più · è')).toBe('"Non più · è"')
  })

  it('carries the class names of the app beside the native words', () => {
    const table = nativeStrings({ native: { watch: { a: 'x' } }, eventKind: { person: 'Persona' }, other: { b: 'y' } })
    expect([...table]).toEqual([['watch.a', 'x'], ['eventKind.person', 'Persona']])
    expect(() => nativeStrings({ native: { a: 'x' } })).toThrow(/eventKind/)
  })

  it('reports a key or placeholder one language lacks', () => {
    const en = new Map([['a', 'x {{n}}'], ['b', 'y']])
    expect(parityProblems(new Map([['en', en], ['it', new Map([['a', 'x {{n}}'], ['b', 'y']])]]))).toEqual([])
    expect(parityProblems(new Map([['en', en], ['it', new Map([['a', 'x']])]])).length).toBe(2)
  })
})
