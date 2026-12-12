import { describe, expect, it } from 'vitest'
import { codeText, prettyJson } from '../code-block-model.js'

describe('codeText', () => {
  it('shows a string as it is and any other value as indented JSON', () => {
    expect(codeText('plain')).toBe('plain')
    expect(codeText({ a: 1 })).toBe('{\n  "a": 1\n}')
    expect(codeText(null)).toBe('null')
  })

  it('does not throw on a value JSON cannot print', () => {
    const cyclic: Record<string, unknown> = {}
    cyclic['self'] = cyclic
    expect(codeText(cyclic)).toBe('[object Object]')
    expect(codeText(undefined)).toBe('undefined')
  })
})

describe('prettyJson', () => {
  it('re-indents JSON and leaves other text alone', () => {
    expect(prettyJson('{"a":[1,2]}')).toContain('\n  "a": [')
    expect(prettyJson('not json')).toBe('not json')
  })
})
