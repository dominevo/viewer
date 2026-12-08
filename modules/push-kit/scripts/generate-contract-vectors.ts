/**
 * Generates the contract vectors the Swift core is tested against.
 *
 * The payloads are produced by the notification backend's OWN code
 * (`IOSPushService.buildAPNsPayload` and `encryptWithPublicKey`), not by a
 * re-implementation, so a change of format there shows up as a failing
 * XCTest here. No server, no database: the service is constructed with two
 * stubs and the push provider module is replaced.
 *
 *   BACKEND_DIR=<checkout of the backend> \
 *     "$BACKEND_DIR/node_modules/.bin/ts-node" --transpile-only \
 *     --project "$BACKEND_DIR/tsconfig.json" modules/push-kit/scripts/generate-contract-vectors.ts
 *
 * Output: modules/push-kit/ios/Tests/Fixtures/*.json. The keys written there
 * are TEST-ONLY throwaways; never register one with a real device.
 *
 * The other mode, `generate-phone-style-vectors.ts` (phone-style key, sealed
 * by the hub's own encryptor), owns the `*phone*` files; this one leaves them
 * in place.
 */
import * as crypto from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'

const backendDir = process.env.BACKEND_DIR
if (!backendDir) throw new Error('BACKEND_DIR is required')
const outDir = path.resolve(__dirname, '../ios/Tests/Fixtures')

// The push provider needs credentials at import time of a real run; the
// payload builder never touches it.
const Module = require('node:module')
const originalLoad = Module._load
Module._load = function (request: string, ...rest: unknown[]) {
  if (request === 'node-apn') {
    return { Provider: class {}, Notification: class { rawPayload: unknown; priority: unknown; topic: unknown } }
  }
  return originalLoad.call(this, request, ...rest)
}

const req = (relative: string) => require(path.join(backendDir, relative))
req('node_modules/reflect-metadata')
const { generateRSAKeyPair } = req('src/common/utils/cryptoUtils')
const { IOSPushService } = req('src/notifications/ios-push.service')
const { NotificationActionType } = req('src/notifications/notifications.types')

const service = new IOSPushService(
  { getTranslatedText: (_l: string, key: string) => key },
  { getEffectiveApnBundleId: async () => 'test.invalid.app' },
)

interface Spec {
  name: string
  keypair: 'primary' | 'other'
  encrypted: boolean
  message: Record<string, unknown>
  settings?: Record<string, unknown>
}

const NOTIFICATION_ID = '3f2b8c1e-5d4a-4e7b-9a10-0c6d2e8f1a42'
const BUCKET_ID = 'a1b2c3d4-0000-4000-8000-00000000b001'
const MESSAGE_ID = 'c9d8e7f6-1111-4222-8333-00000000a001'

const baseMessage = {
  id: MESSAGE_ID,
  bucketId: BUCKET_ID,
  title: 'Front door',
  body: 'Person detected',
  subtitle: 'Camera 1',
  sound: 'default',
  deliveryType: 'NORMAL',
  attachments: [{ mediaType: 'IMAGE', url: 'https://hub.example.test/media/snap.jpg?sig=SIGNATURE-VALUE-1' }],
  actions: [],
  bucket: { id: BUCKET_ID, iconUrl: 'https://hub.example.test/icon.png' },
}

const specs: Spec[] = [
  {
    name: 'dominevo-actions',
    keypair: 'primary',
    encrypted: true,
    message: {
      ...baseMessage,
      tapAction: { type: NotificationActionType.NAVIGATE, value: 'https://viewer.example.test/camera/12?at=1&hub=h' },
      actions: [
        { type: NotificationActionType.OPEN_NOTIFICATION, value: NOTIFICATION_ID, title: 'Open' },
        {
          type: NotificationActionType.BACKGROUND_CALL,
          value: 'POST::https://hub.example.test/api/ack?sig=SIGNATURE-VALUE-2',
          title: 'Acknowledge',
          authenticationRequired: true,
        },
      ],
    },
  },
  {
    name: 'ipv6-background-call',
    keypair: 'primary',
    encrypted: true,
    message: {
      ...baseMessage,
      attachments: [],
      actions: [
        {
          type: NotificationActionType.BACKGROUND_CALL,
          value: 'POST::http://[::1]:8080/api/ack?sig=SIGNATURE-VALUE-3',
          title: 'Acknowledge',
        },
      ],
    },
  },
  {
    name: 'unicode-and-api-actions',
    keypair: 'primary',
    encrypted: true,
    message: {
      ...baseMessage,
      title: 'Cancello — città',
      body: 'Movimento rilevato 🚪 “OK”',
      subtitle: '',
      attachments: [],
    },
    settings: { autoAddDeleteAction: true, autoAddMarkAsReadAction: true, defaultSnoozes: [15] },
  },
  {
    name: 'critical-no-extras',
    keypair: 'primary',
    encrypted: true,
    message: { ...baseMessage, deliveryType: 'CRITICAL', attachments: [], bucket: null },
  },
  {
    name: 'plaintext-payload',
    keypair: 'primary',
    encrypted: false,
    message: {
      ...baseMessage,
      actions: [
        {
          type: NotificationActionType.BACKGROUND_CALL,
          value: 'POST::https://hub.example.test/api/ack?sig=SIGNATURE-VALUE-4',
          title: 'Acknowledge',
        },
      ],
    },
  },
  {
    name: 'sealed-for-another-key',
    keypair: 'other',
    encrypted: true,
    message: baseMessage,
  },
]

function nodeDecrypt(encoded: string, privateKeyPem: string): string {
  const envelope = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'))
  const aesKey = crypto.privateDecrypt(
    { key: privateKeyPem, oaepHash: 'sha256', padding: crypto.constants.RSA_PKCS1_OAEP_PADDING },
    Buffer.from(envelope.k, 'base64'),
  )
  const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, Buffer.from(envelope.i, 'base64'))
  decipher.setAuthTag(Buffer.from(envelope.t, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(envelope.p, 'base64')), decipher.final()]).toString('utf8')
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true })
  for (const old of fs.readdirSync(outDir)) {
    if (old.endsWith('.json') && !old.includes('phone')) fs.unlinkSync(path.join(outDir, old))
  }

  const keys: Record<string, { publicKey: string; privateKey: string }> = {
    primary: await generateRSAKeyPair(),
    other: await generateRSAKeyPair(),
  }
  const keyFiles = { primary: 'TEST-ONLY-keypair.json', other: 'TEST-ONLY-keypair-other.json' }
  for (const id of ['primary', 'other'] as const) {
    fs.writeFileSync(
      path.join(outDir, keyFiles[id]),
      JSON.stringify(
        {
          WARNING: 'TEST-ONLY throwaway key generated for contract tests. Never register it with a device.',
          // The backend hands the device a JSON-encoded PEM string; stored verbatim.
          privateKey: keys[id].privateKey,
          publicKey: keys[id].publicKey,
        },
        null,
        2,
      ) + '\n',
    )
  }

  for (const spec of specs) {
    const notification = { id: NOTIFICATION_ID, message: spec.message }
    const device = spec.encrypted ? { id: 'device-test', publicKey: keys[spec.keypair].publicKey } : undefined
    const settings = spec.settings ?? {
      autoAddDeleteAction: false,
      autoAddMarkAsReadAction: false,
      autoAddOpenNotificationAction: false,
      defaultSnoozes: [],
      defaultPostpones: [],
    }
    const { payload } = await service.buildAPNsPayload(notification, settings, device)

    let plaintext: unknown = null
    if (payload.e) {
      plaintext = JSON.parse(nodeDecrypt(payload.e, JSON.parse(keys[spec.keypair].privateKey)))
    }
    fs.writeFileSync(
      path.join(outDir, `vector-${spec.name}.json`),
      JSON.stringify(
        { name: spec.name, key: keyFiles[spec.keypair], sealedForOtherKey: spec.keypair === 'other', userInfo: payload, plaintext },
        null,
        2,
      ) + '\n',
    )
    console.log(`wrote vector-${spec.name}.json (${payload.e ? 'sealed' : 'plain'})`)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
