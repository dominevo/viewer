/** The state the shell gives the signature of an app build: the library's answer, and `unknown` where it cannot be asked (planning#909). */
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import vectors from '@dominevo/types/app-build-signing-vectors.json'
import { appBuildSigningText, type AppBuildVerifier } from '@dominevo/types/client'
import { nodeAppBuildVerifier } from '@dominevo/types/node'

import { describe, expect, it, vi } from 'vitest'

import { buildSignatureState, OUR_APPS, type BuildSignatureQuestion, type OurApps } from '../build-signature.js'

const rawKey = (key: KeyObject): string => key.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')
const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const raw = rawKey(publicKey)
  return { privateKey, raw, fingerprint: createHash('sha256').update(Buffer.from(raw, 'base64')).digest('hex') }
}
const ourKey = pair()
const authorKey = pair()
const strangerKey = pair()

const [NATIVE, WEB] = ['a'.repeat(64), 'b'.repeat(64)]
const FIELDS = { addonId: 'addon-cal', appId: 'cal', version: '1.0.0+abc', hostApi: 3, webSha256: WEB }
const OURS: OurApps = { packageNames: new Set(['@example/ours']), keys: { 'test-key': ourKey.raw } }

const signatureBy = (packageName: string, privateKey: KeyObject): string => {
  const text = appBuildSigningText({ ...FIELDS, packageName, nativeSha256: NATIVE })
  if (text.status !== 'ok') throw new Error('no text')
  return sign(null, Buffer.from(text.text), privateKey).toString('base64')
}
const OUR_SIGNATURE = { keyId: 'test-key', value: signatureBy('@example/ours', ourKey.privateKey) }
const THEIR_SIGNATURE = { keyId: authorKey.fingerprint, value: signatureBy('@example/theirs', authorKey.privateKey) }
const AUTHOR = { acceptedKey: authorKey.raw, fingerprint: authorKey.fingerprint }

const ours = (over: Partial<BuildSignatureQuestion> = {}) =>
  buildSignatureState({ signed: { ...FIELDS, signature: OUR_SIGNATURE }, publisher: { packageName: '@example/ours', author: null }, nativeSha256: NATIVE, verifier: nodeAppBuildVerifier, ours: OURS, ...over })
const theirs = (over: Partial<BuildSignatureQuestion> = {}) =>
  ours({ signed: { ...FIELDS, signature: THEIR_SIGNATURE }, publisher: { packageName: '@example/theirs', author: AUTHOR }, ...over })

describe('the state of a signature', () => {
  it('good, ours and an author', () => {
    expect(ours()).toEqual({ state: 'signed-ours', reason: 'verified' })
    expect(theirs()).toEqual({ state: 'signed-author', reason: 'verified' })
  })
  it('over other bytes, or other names, is a bad signature', () => {
    expect(ours({ nativeSha256: 'c'.repeat(64) }).state).toBe('bad-signature')
    expect(ours({ signed: { ...FIELDS, version: '1.0.1', signature: OUR_SIGNATURE } }).state).toBe('bad-signature')
    expect(theirs({ nativeSha256: 'c'.repeat(64) }).state).toBe('bad-signature')
  })
  it('of a key nobody accepted waits for the administrator, or is bad when the hub never saw it', () => {
    const signed = { ...FIELDS, signature: { keyId: strangerKey.fingerprint, value: signatureBy('@example/theirs', strangerKey.privateKey) } }
    expect(theirs({ signed, publisher: { packageName: '@example/theirs', author: { ...AUTHOR, pendingFingerprint: strangerKey.fingerprint } } }).state).toBe('key-changed')
    expect(theirs({ signed })).toEqual({ state: 'bad-signature', reason: 'key-not-known' })
  })
  it('of one of our names ignores the key the hub gives', () => {
    const publisher = { packageName: '@example/ours', author: AUTHOR }
    expect(ours({ publisher, signed: { ...FIELDS, signature: { keyId: authorKey.fingerprint, value: OUR_SIGNATURE.value } } }).state).toBe('bad-signature')
  })
  it('without a signature is unsigned, with or without a verifier', () => {
    for (const verifier of [nodeAppBuildVerifier, null]) {
      expect(ours({ signed: { ...FIELDS, signature: null }, verifier })).toEqual({ state: 'unsigned', reason: 'no-signature' })
      expect(theirs({ signed: { ...FIELDS, signature: null }, verifier })).toEqual({ state: 'unsigned', reason: 'no-signature-key-accepted' })
    }
  })
  it('with a missing web digest is unknown', () => {
    expect(ours({ signed: { ...FIELDS, webSha256: null, signature: OUR_SIGNATURE } })).toEqual({ state: 'unknown', reason: 'digest-missing' })
  })
  it('with no verifier is unknown, never valid', () => {
    expect(ours({ verifier: null })).toEqual({ state: 'unknown', reason: null })
    expect(theirs({ verifier: null })).toEqual({ state: 'unknown', reason: null })
  })
  it('with a verifier that throws is unknown', () => {
    const verifier: AppBuildVerifier = { fingerprintOf: () => { throw new Error('no sha512') }, verify: () => { throw new Error('no sha512') } }
    expect(ours({ verifier })).toEqual({ state: 'unknown', reason: null })
    expect(theirs({ verifier })).toEqual({ state: 'unknown', reason: null })
  })
  it('from a hub that names no package is unknown', () => {
    expect(ours({ publisher: { packageName: null, author: null } })).toEqual({ state: 'unknown', reason: null })
  })
  it('of one of our names while no key of ours is compiled in is unknown', () => {
    expect(ours({ ours: { packageNames: OURS.packageNames, keys: {} } })).toEqual({ state: 'unknown', reason: null })
    expect(OUR_APPS.keys).toEqual({})
  })
})

interface StateVector {
  readonly name: string
  readonly build: { readonly packageName: string; readonly addonId: string; readonly appId: string; readonly version: string; readonly hostApi: number; readonly nativeSha256?: string | null; readonly webSha256?: string | null }
  readonly signature?: BuildSignatureQuestion['signed']['signature']
  readonly trust: { readonly kind: string; readonly keys?: Record<string, string>; readonly devKeys?: Record<string, string>; readonly author?: BuildSignatureQuestion['publisher']['author'] }
  readonly verifies: readonly string[]
  readonly expected: { readonly state: string; readonly reason: string }
}
const STATES: readonly StateVector[] = JSON.parse(JSON.stringify(vectors.states))

describe('the shared state vectors, through the shell', () => {
  it('are format 2 and hold the two cases of an author with no accepted key', () => {
    expect(vectors.format).toBe(2)
    expect(STATES.filter((v) => v.expected.reason === 'no-accepted-key')).toHaveLength(2)
  })
  it.each(STATES)('$name', ({ build, signature, trust, verifies, expected }) => {
    const verify = vi.fn((publicKey: string) => verifies.includes(publicKey))
    const { packageName, nativeSha256, ...signed } = build
    const mine = trust.kind === 'ours'
    expect(
      buildSignatureState({
        signed: { ...signed, webSha256: signed.webSha256 ?? null, signature: signature ?? null },
        publisher: { packageName, author: trust.author ?? null },
        nativeSha256: nativeSha256 ?? null,
        verifier: { fingerprintOf: nodeAppBuildVerifier.fingerprintOf, verify },
        ours: { packageNames: new Set(mine ? [packageName] : []), keys: trust.keys ?? {}, ...(trust.devKeys === undefined ? {} : { devKeys: trust.devKeys }) },
      }),
    ).toEqual(expected)
  })
})
