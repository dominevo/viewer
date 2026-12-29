import { generateKeyPairSync, sign } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkHubProof } from '../check.js'
import { parseP256PublicKey, type Es256Input, type P256PublicKey } from '../es256.js'
import { nativeEs256, type NativeEs256 } from '../native-es256.js'
import { webCryptoEs256 } from '../web-es256.js'
import { createTestHub, spkiOf } from './node-es256.js'
import { readHubProofVectors } from './shared-vectors.js'

const keyOf = (spki: string): P256PublicKey => {
  const key = parseP256PublicKey(spki)
  if (key === null) throw new Error('not a P-256 key')
  return key
}

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const message = new Uint8Array(Buffer.from('a text'))
const input: Es256Input = {
  publicKey: keyOf(spkiOf(publicKey).toString('base64url')),
  message,
  signature: new Uint8Array(sign('sha256', message, { key: privateKey, dsaEncoding: 'ieee-p1363' })),
}
/** The last byte of `y` changed: the frame is right, the point is not on the curve. */
const besideTheCurve = (): P256PublicKey => {
  const spki = Uint8Array.from(input.publicKey.spki, (byte, index) => (index === 90 ? byte ^ 1 : byte))
  return { spki, point: spki.slice(-65) }
}

describe('the verifier of the native module', () => {
  const answering = (answer: string): NativeEs256 => ({ verify: () => Promise.resolve(answer) })

  it('is not there in a build without the module, or with an older module', () => {
    expect(nativeEs256(null)).toBeNull()
    expect(nativeEs256({})).toBeNull()
  })

  it('hands over the key, the signature and the text, in this order', async () => {
    const verify = vi.fn((_spki: Uint8Array, _signature: Uint8Array, _message: Uint8Array) => Promise.resolve('valid'))
    expect(await nativeEs256({ verify })?.(input)).toBe('valid')
    expect(verify.mock.calls).toEqual([[input.publicKey.spki, input.signature, input.message]])
  })

  it('keeps the module as the receiver of the call', async () => {
    const module = {
      answer: 'valid',
      verify(): Promise<string> {
        return Promise.resolve(this.answer)
      },
    }
    expect(await nativeEs256(module)?.(input)).toBe('valid')
  })

  it('tells a wrong signature, a key it cannot use and a failure apart', async () => {
    expect(await nativeEs256(answering('invalid'))?.(input)).toBe('invalid')
    expect(await nativeEs256(answering('unusable-key'))?.(input)).toBe('unusable-key')
    await expect(nativeEs256(answering('Valid'))?.(input)).rejects.toThrow('unknown answer')
    await expect(nativeEs256({ verify: () => Promise.reject(new Error('broken')) })?.(input)).rejects.toThrow('broken')
  })
})

describe('the verifier of the browser', () => {
  it('is not there on a page without WebCrypto', () => {
    expect(webCryptoEs256(undefined)).toBeNull()
  })

  it('accepts what the key signed, and nothing else', async () => {
    const verify = webCryptoEs256(crypto.subtle)
    expect(await verify?.(input)).toBe('valid')
    expect(await verify?.({ ...input, message: new Uint8Array(6) })).toBe('invalid')
    expect(await verify?.({ ...input, publicKey: keyOf(createTestHub().publicKeySpki) })).toBe('invalid')
    for (const length of [0, 63, 65]) {
      expect(await verify?.({ ...input, signature: new Uint8Array(length) }), String(length)).toBe('invalid')
    }
    expect(await verify?.({ ...input, signature: new Uint8Array(64) })).toBe('invalid')
  })

  it('cannot use a point that is not on the curve', async () => {
    expect(await webCryptoEs256(crypto.subtle)?.({ ...input, publicKey: besideTheCurve() })).toBe('unusable-key')
  })

  it('throws when the library fails: that says nothing about the key', async () => {
    const failing = (): Promise<never> => Promise.reject(new DOMException('no', 'OperationError'))
    await expect(webCryptoEs256({ importKey: failing, verify: failing })?.(input)).rejects.toThrow('no')
  })
})

describe('the verifier of the app', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('is not there on a phone whose build has no native check', async () => {
    expect((await import('../app-es256.js')).appEs256).toBeNull()
  })

  it('is WebCrypto on the web and on desktop, and is not there without it', async () => {
    expect(await (await import('../app-es256.web.js')).appEs256?.(input)).toBe('valid')
    vi.resetModules()
    vi.stubGlobal('crypto', {})
    expect((await import('../app-es256.web.js')).appEs256).toBeNull()
    vi.resetModules()
    vi.stubGlobal('crypto', undefined)
    expect((await import('../app-es256.web.js')).appEs256).toBeNull()
  })
})

const vectors = readHubProofVectors()

describe.skipIf(vectors === null)('the shared vectors, with WebCrypto', () => {
  it.each(vectors?.proofs ?? [])('$name', async ({ key, asked, answer, verifies, accept }) => {
    const verify = webCryptoEs256(crypto.subtle)
    if (verify === null) throw new Error('Node has WebCrypto')
    const spki = vectors?.publicKeys[key]?.publicKeySpki ?? ''
    if (parseP256PublicKey(spki) === null) {
      // A key this app does not even keep: `check.spec.ts` says which one.
      expect([verifies, accept]).toEqual([false, false])
      return
    }
    const verdict = await checkHubProof(
      { asked, key: keyOf(spki), body: JSON.stringify(answer) },
      { takeNonce: () => true, verify, wallNow: () => 0 },
    )
    expect(verdict.ok).toBe(accept)
    if (!verdict.ok) expect(verdict.reason === 'way-in').toBe(verifies)
  })
})
