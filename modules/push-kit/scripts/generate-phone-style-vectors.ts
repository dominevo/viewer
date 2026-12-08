/**
 * Second mode of the contract vectors: the key is phone-style and the sealing
 * is the HUB's own encryptor, not the notification backend's.
 *
 * "Phone-style" means what `PushKeyPair` produces on a device: an RSA-2048
 * key whose private half is a bare PKCS#1 PEM (`BEGIN RSA PRIVATE KEY`) and
 * whose public half is the JWK `{alg, e, ext, kty, n}` plus the fingerprint
 * `base64url(SHA256(n || e))`. The XCTests then decrypt what the hub sealed
 * with that JWK, and check that `PushKeyPair` derives the same JWK and
 * fingerprint from the PEM.
 *
 *   HUB_ENCRYPTOR=<hub checkout>/packages/addon-provider-personal-devices/src/push/envelope-encryptor.ts \
 *     npx tsx modules/push-kit/scripts/generate-phone-style-vectors.ts      # run from the hub checkout
 *
 * Writes only `TEST-ONLY-keypair-phone*.json` and `vector-phone-*.json` into
 * modules/push-kit/ios/Tests/Fixtures; the notification backend's vectors are
 * left alone. The keys are TEST-ONLY throwaways; never register one with a
 * real device.
 */
import * as crypto from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'

const encryptorPath = process.env.HUB_ENCRYPTOR
if (!encryptorPath) throw new Error('HUB_ENCRYPTOR is required')
const outDir = path.resolve(path.dirname(process.argv[1] ?? ''), '../ios/Tests/Fixtures')

interface HubEncryptor {
  encryptWithPublicKey(text: string, publicKeyJwk: string): Promise<string>
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const hub: HubEncryptor = require(path.resolve(encryptorPath))

interface PhoneKey {
  pem: string
  jwk: string
  fingerprint: string
}

function phoneStyleKey(): PhoneKey {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString()
  const exported = crypto.createPublicKey(privateKey).export({ format: 'jwk' })
  const jwk = JSON.stringify({ alg: 'RSA-OAEP-256', e: exported.e, ext: true, kty: 'RSA', n: exported.n })
  const digest = crypto
    .createHash('sha256')
    .update(Buffer.concat([Buffer.from(exported.n ?? '', 'base64url'), Buffer.from(exported.e ?? '', 'base64url')]))
    .digest('base64url')
  return { pem, jwk, fingerprint: digest }
}

const NOTIFICATION_ID = '3f2b8c1e-5d4a-4e7b-9a10-0c6d2e8f1a42'
const BUCKET_ID = 'a1b2c3d4-0000-4000-8000-00000000b001'
const MESSAGE_ID = 'c9d8e7f6-1111-4222-8333-00000000a001'

const plaintexts: Record<string, Record<string, unknown>> = {
  'hub-sealed': {
    tit: 'Front door',
    bdy: 'Person detected',
    stl: 'Camera 1',
    att: ['IMAGE:https://hub.example.test/media/snap.jpg?sig=SIGNATURE-VALUE-1'],
    tp: { t: 4, v: 'https://viewer.example.test/camera/12?at=1&hub=h' },
    a: [{ title: 'Acknowledge', t: 5, v: 'POST::https://hub.example.test/api/ack?sig=SIGNATURE-VALUE-2' }],
  },
  'hub-sealed-unicode': { tit: 'Cancello — città', bdy: 'Movimento rilevato 🚪 “OK”' },
  'hub-sealed-for-previous-key': { tit: 'Sealed before the rotation', bdy: 'Opens with the previous key only' },
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true })
  for (const old of fs.readdirSync(outDir)) {
    if (old.startsWith('TEST-ONLY-keypair-phone') || old.startsWith('vector-phone-')) {
      fs.unlinkSync(path.join(outDir, old))
    }
  }
  const keys = { current: phoneStyleKey(), previous: phoneStyleKey() }
  const keyFiles = { current: 'TEST-ONLY-keypair-phone.json', previous: 'TEST-ONLY-keypair-phone-prev.json' }
  for (const id of ['current', 'previous'] as const) {
    fs.writeFileSync(
      path.join(outDir, keyFiles[id]),
      JSON.stringify(
        {
          WARNING: 'TEST-ONLY throwaway key generated for contract tests. Never register it with a device.',
          privateKey: keys[id].pem,
          publicKeyJwk: keys[id].jwk,
          keyFingerprint: keys[id].fingerprint,
        },
        null,
        2,
      ) + '\n',
    )
  }

  for (const [name, plaintext] of Object.entries(plaintexts)) {
    const keyId = name === 'hub-sealed-for-previous-key' ? 'previous' : 'current'
    const e = await hub.encryptWithPublicKey(JSON.stringify(plaintext), keys[keyId].jwk)
    const userInfo = {
      aps: { alert: { title: 'Encrypted Notification' }, 'mutable-content': 1 },
      n: NOTIFICATION_ID,
      b: BUCKET_ID,
      m: MESSAGE_ID,
      e,
    }
    fs.writeFileSync(
      path.join(outDir, `vector-phone-${name}.json`),
      JSON.stringify({ name: `phone-${name}`, key: keyFiles[keyId], sealedForOtherKey: false, userInfo, plaintext }, null, 2) +
        '\n',
    )
    console.log(`wrote vector-phone-${name}.json (sealed for the ${keyId} phone key)`)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
