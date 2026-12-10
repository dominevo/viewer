#!/usr/bin/env node
/**
 * Debug only: exercises the notification service extension on an iOS
 * simulator without a hub and without the app having registered.
 *
 *   node modules/push-kit/scripts/simulator-push.mjs [--bundle app.dominevo.viewer]
 *        [--device booted] [--vector dominevo-actions] [--plain]
 *        [--live https://hub.example.com/embed/live?...]
 *
 * It (1) copies the TEST-ONLY fixture key into the app group container, where
 * the extension reads it ONLY in a simulator Debug build (`DebugFixtureKey`),
 * (2) seals a payload for the fixture public key — or pushes a stored
 * contract vector as-is with --vector — (3) serves a PNG on loopback for the
 * attachment, (4) `simctl push`es the payload and (5) prints the extension's
 * own log lines. The app must be installed on the simulator and must have
 * been allowed to show notifications.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const fixtures = path.resolve(here, '../ios/Tests/Fixtures')
const args = new Map()
for (let i = 2; i < process.argv.length; i++) {
  const flag = process.argv[i]
  if (!flag.startsWith('--')) continue
  const next = process.argv[i + 1]
  if (next && !next.startsWith('--')) { args.set(flag.slice(2), next); i++ } else args.set(flag.slice(2), 'true')
}
const bundle = args.get('bundle') ?? 'app.dominevo.viewer'
const device = args.get('device') ?? 'booted'
const simctl = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8' })

const keypair = JSON.parse(fs.readFileSync(path.join(fixtures, 'TEST-ONLY-keypair.json'), 'utf8'))

// 1. the fixture key, where the debug build looks for it
const groups = simctl('get_app_container', device, bundle, 'groups').trim().split('\n')
const groupLine = groups.find((line) => line.includes('group.'))
if (!groupLine) throw new Error(`no app group container for ${bundle}: is the app installed?`)
const container = groupLine.split('\t')[1].trim()
fs.writeFileSync(path.join(container, 'pushkit-debug-private-key.json'), keypair.privateKey)

// 2. the payload
function seal(object) {
  const publicKey = crypto.createPublicKey({ key: JSON.parse(keypair.publicKey), format: 'jwk' })
  const aes = crypto.randomBytes(32)
  const nonce = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', aes, nonce)
  const body = Buffer.concat([cipher.update(JSON.stringify(object), 'utf8'), cipher.final()])
  const wire = {
    k: crypto.publicEncrypt({ key: publicKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, aes).toString('base64'),
    i: nonce.toString('base64'),
    p: body.toString('base64'),
    t: cipher.getAuthTag().toString('base64'),
  }
  return Buffer.from(JSON.stringify(wire)).toString('base64')
}

// 3. a PNG on loopback (the extension carries the app's local-network ATS exception)
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const server = http.createServer((_req, res) => { res.setHeader('content-type', 'image/png'); res.end(png) })
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port

let payload
if (args.has('vector')) {
  payload = JSON.parse(fs.readFileSync(path.join(fixtures, `vector-${args.get('vector')}.json`), 'utf8')).userInfo
} else {
  const plain = args.has('plain')
  const content = {
    tit: 'Front door', bdy: 'Person detected', stl: 'Camera 1',
    att: [`IMAGE:http://127.0.0.1:${port}/snap.png`, ...(args.has('live') ? [`LIVE:${args.get('live')}`] : [])],
    act: [
      { t: 3, title: 'Open' },
      { t: 5, title: 'Disarm', v: `POST::http://127.0.0.1:${port}/disarm?sig=SIG`, authenticationRequired: true },
    ],
  }
  payload = {
    aps: { alert: { title: 'Encrypted Notification' }, sound: 'default', 'mutable-content': 1, 'thread-id': 'a1b2c3d4-0000-4000-8000-00000000b001' },
    n: '3f2b8c1e-5d4a-4e7b-9a10-0c6d2e8f1a42', b: 'a1b2c3d4-0000-4000-8000-00000000b001',
    ...(plain ? { ...content, e: undefined } : { e: seal(content) }),
  }
}
const payloadFile = path.join(fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'pushkit-')), 'payload.json')
fs.writeFileSync(payloadFile, JSON.stringify(payload))

// 5. the extension's log lines (redacted by the kit, safe to print)
const log = spawn('xcrun', ['simctl', 'spawn', device, 'log', 'stream', '--style', 'compact', '--predicate',
  `subsystem BEGINSWITH "${bundle}" AND category == "push-kit"`], { stdio: 'inherit' })
await new Promise((resolve) => setTimeout(resolve, 1500))

// 4. push
console.log(simctl('push', device, bundle, payloadFile).trim())
await new Promise((resolve) => setTimeout(resolve, 12000))
log.kill()
server.close()
