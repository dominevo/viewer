/** The answers of the signature check, with the verifier and the signed text handed in (planning#909). */
import { generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { checkSignature, type SignatureCheck, type SigningText } from '../build-signature.js'

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const [NATIVE, WEB] = ['a'.repeat(64), 'b'.repeat(64)]
/** Stands in for the one text function of the types package: any text in which every field counts. */
const text: SigningText = (input) => {
  if (input.appId.includes('\n')) return { status: 'refused' }
  if (input.nativeSha256 === null || input.webSha256 === null) return { status: 'unknown' }
  return { status: 'ok', text: JSON.stringify([input.addonId, input.appId, input.version, input.hostApi, input.nativeSha256, input.webSha256]) }
}
const KEYS: Readonly<Record<string, KeyObject>> = { 'test-key': publicKey }
const FIELDS = { addonId: 'addon-cal', appId: 'cal', version: '1.0.0+abc', hostApi: 3, webSha256: WEB }
const signedText = text({ ...FIELDS, nativeSha256: NATIVE })
const value = sign(null, Buffer.from(signedText.status === 'ok' ? signedText.text : ''), privateKey).toString('base64')

function check(over: Partial<SignatureCheck<KeyObject>> = {}, signed: Partial<SignatureCheck<KeyObject>['signed']> = {}) {
  return checkSignature({
    signed: { ...FIELDS, signature: { keyId: 'test-key', value }, ...signed },
    nativeSha256: NATIVE,
    text,
    verify: (message, signature, key) => verify(null, Buffer.from(message), key, Buffer.from(signature, 'base64')),
    keyOf: (keyId) => KEYS[keyId] ?? null,
    ...over,
  })
}

describe('a signature', () => {
  it('over these very bytes and names is valid', () => {
    expect(check()).toBe('valid')
  })
  it('over anything else is wrong', () => {
    expect(check({ nativeSha256: 'c'.repeat(64) })).toBe('wrong')
    for (const other of [{ addonId: 'x' }, { appId: 'x' }, { version: '1.0.1' }, { hostApi: 4 }, { webSha256: 'd'.repeat(64) }]) expect(check({}, other)).toBe('wrong')
    expect(check({}, { signature: { keyId: 'test-key', value: 'AAAA' } })).toBe('wrong')
  })
  it('the verifier throws over is wrong', () => {
    expect(check({ verify: () => { throw new Error('63 bytes') } })).toBe('wrong')
  })
  it('that is not there, or for names no signature can speak for, is no signature', () => {
    expect(check({}, { signature: null })).toBe('unsigned')
    expect(check({}, { appId: 'a\nb' })).toBe('unsigned')
  })
  it('with a digest nobody gave is not known, whatever the key: never a refusal', () => {
    const verifier = vi.fn(() => false)
    expect(check({ verify: verifier }, { webSha256: null })).toBe('unknown')
    expect(check({ nativeSha256: null })).toBe('unknown')
    expect(check({}, { webSha256: null, signature: { keyId: 'nobody', value } })).toBe('unknown')
    expect(verifier).not.toHaveBeenCalled()
  })
  it('of a key this app does not have says so, and nothing is verified', () => {
    const verifier = vi.fn(() => true)
    expect(check({ verify: verifier }, { signature: { keyId: 'nobody', value } })).toBe('unknown-key')
    expect(verifier).not.toHaveBeenCalled()
  })
})
