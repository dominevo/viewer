import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { KEEP_SECRET, canClearSecret, secretInputText, secretPayload, secretStatus, typedSecret } from '../secret-field-model.js'

describe('secret field', () => {
  it('the input never shows a stored value: keep and clear are empty', () => {
    expect(secretInputText(KEEP_SECRET)).toBe('')
    expect(secretInputText({ kind: 'clear' })).toBe('')
    expect(secretInputText({ kind: 'set', value: 'typed' })).toBe('typed')
  })

  it('the component has no way to be handed the stored value', () => {
    const source = readFileSync(new URL('../SecretField.tsx', import.meta.url), 'utf8')
    const start = source.indexOf('export interface SecretFieldProps')
    const props = source.slice(start, source.indexOf('}\n', start)).replace(/\/\*\*.*?\*\//g, '')
    expect(props).not.toMatch(/\bvalue\b|\bstored\b|\bsecret\??:\s*string/)
    expect(props).toContain('isSet: boolean')
  })

  it('says set / not set from the flag alone', () => {
    expect(secretStatus(true, KEEP_SECRET)).toBe('set')
    expect(secretStatus(false, KEEP_SECRET)).toBe('not-set')
    expect(secretStatus(true, { kind: 'set', value: 'x' })).toBe('will-replace')
    expect(secretStatus(true, { kind: 'clear' })).toBe('will-clear')
  })

  it('typing is a replacement; erasing it all goes back to keep', () => {
    expect(typedSecret('abc')).toEqual({ kind: 'set', value: 'abc' })
    expect(typedSecret('')).toEqual(KEEP_SECRET)
  })

  it('clearing is explicit and only offered where there is something to clear', () => {
    expect(canClearSecret(true, KEEP_SECRET)).toBe(true)
    expect(canClearSecret(false, KEEP_SECRET)).toBe(false)
    expect(canClearSecret(true, { kind: 'clear' })).toBe(false)
  })

  it('the wire value: untouched is left alone, cleared is null', () => {
    expect(secretPayload(KEEP_SECRET)).toBeUndefined()
    expect(secretPayload({ kind: 'set', value: 'n' })).toBe('n')
    expect(secretPayload({ kind: 'clear' })).toBeNull()
  })
})
