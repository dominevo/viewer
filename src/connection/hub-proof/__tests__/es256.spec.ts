import { generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { base64UrlToBytes } from '../base64url-decode.js'
import { parseP256PublicKey, type Es256Verdict } from '../es256.js'
import { createTestHub, nodeEs256, spkiOf } from './node-es256.js'

const text = (bytes: Buffer): string => bytes.toString('base64url')

describe('base64UrlToBytes', () => {
  it('reads what Node writes, for every length', () => {
    for (let length = 0; length < 70; length += 1) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 37 + length * 11) & 255)
      expect(base64UrlToBytes(text(Buffer.from(bytes)))).toEqual(bytes)
    }
  })

  it.each(['A', 'AAAAA', 'AA==', 'AA=', 'A+AA', 'A/AA', 'AA A', 'AA\n', 'é'])('refuses %j', (value) => {
    expect(base64UrlToBytes(value)).toBeNull()
  })

  it('refuses a second spelling of the same bytes', () => {
    expect(base64UrlToBytes('AA')).toEqual(new Uint8Array(1))
    expect(base64UrlToBytes('AB')).toBeNull()
    expect(base64UrlToBytes('AAB')).toBeNull()
  })
})

describe('parseP256PublicKey', () => {
  const hub = createTestHub()
  const good = Buffer.from(hub.publicKeySpki, 'base64url')
  const changed = (index: number, value: number): string => {
    const copy = Buffer.from(good)
    copy[index] = value
    return text(copy)
  }

  it('reads a P-256 key, whole and as its point', () => {
    const key = parseP256PublicKey(hub.publicKeySpki)
    expect(key?.spki).toEqual(new Uint8Array(good))
    expect(key?.point).toEqual(new Uint8Array(good.subarray(-65)))
  })

  it.each([
    ['nothing', ''],
    ['no base64url', `${hub.publicKeySpki.slice(0, -1)}=`],
    ['one byte less', text(good.subarray(0, -1))],
    ['one byte more', text(Buffer.concat([good, Buffer.alloc(1)]))],
    ['another curve of the same length', changed(22, 0x08)],
    ['a compressed point', changed(26, 0x02)],
    ['a P-384 key', text(spkiOf(generateKeyPairSync('ec', { namedCurve: 'P-384' }).publicKey))],
    ['a secp256k1 key', text(spkiOf(generateKeyPairSync('ec', { namedCurve: 'secp256k1' }).publicKey))],
    ['an Ed25519 key', text(spkiOf(generateKeyPairSync('ed25519').publicKey))],
    ['the bare point', text(good.subarray(-65))],
  ])('refuses %s', (_name, spki) => {
    expect(parseP256PublicKey(spki)).toBeNull()
  })

  it('leaves a point that is not on the curve to the verifier, which refuses it', async () => {
    const key = parseP256PublicKey(changed(90, (good[90] ?? 0) ^ 1))
    if (key === null) throw new Error('the frame of the key is right')
    const verify = async (): Promise<Es256Verdict> =>
      nodeEs256({ publicKey: key, message: new Uint8Array(1), signature: new Uint8Array(64).fill(1) })
    await expect(verify()).rejects.toThrow()
  })
})
