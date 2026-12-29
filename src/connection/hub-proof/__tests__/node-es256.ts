/** ES256 for the specs, by Node's own crypto: a verifier behind the interface of the app, and hubs that sign. */
import { createHash, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto'
import type { Es256Verifier } from '../es256.js'
import { hubProofText, type HubProofVia } from '../wire.js'

export const nodeEs256: Es256Verifier = ({ publicKey, message, signature }) => {
  const key = createPublicKey({ key: Buffer.from(publicKey.spki), format: 'der', type: 'spki' })
  return Promise.resolve(verify('sha256', message, { key, dsaEncoding: 'ieee-p1363' }, signature) ? 'valid' : 'invalid')
}

export interface SignedOver {
  readonly origin: string
  readonly nonce: string
  readonly via: HubProofVia
  readonly ts: number
}

export interface TestHub {
  readonly keyId: string
  readonly publicKeySpki: string
  answer(over: SignedOver): Record<string, unknown>
}

export function spkiOf(key: KeyObject): Buffer {
  return key.export({ type: 'spki', format: 'der' })
}

/** A hub with a key made for one spec. */
export function createTestHub(): TestHub {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const spki = spkiOf(publicKey)
  const keyId = createHash('sha256').update(spki).digest('hex').slice(0, 16)
  return {
    keyId,
    publicKeySpki: spki.toString('base64url'),
    answer: ({ origin, nonce, via, ts }) => {
      const text = hubProofText({ origin, nonce, keyId, ts, via })
      const sig = sign('sha256', Buffer.from(text), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')
      return { v: 1, keyId, alg: 'ES256', ts, via, sig }
    },
  }
}
