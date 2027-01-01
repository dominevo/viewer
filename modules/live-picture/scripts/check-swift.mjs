/**
 * Runs the Swift tests of this module on this Mac, then type-checks what the phone gets (rules, layer, picture in
 * picture, trial) against the iPhone SDK, as one module with the protocol and carriers of live-call. The Expo view
 * (`ios/Module`) needs ExpoModulesCore and is checked by the app's own build.
 *
 * With `HUB_DIR`, a checkout of the server: the vectors must be what its schema says now, and every text a whole view
 * says in the tests is read by its reader.
 *
 *   [HUB_DIR=…] node modules/live-picture/scripts/check-swift.mjs [arguments of `swift test`]
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const MODULE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MODULES = path.dirname(MODULE)
const PHONE_PARTS = ['live-call/ios/Core', 'live-call/ios/Carriers', 'live-picture/ios/Core', 'live-picture/ios/Render', 'live-picture/ios/Pip', 'live-picture/ios/Trial']

const HUB = process.env.HUB_DIR
const work = mkdtempSync(path.join(tmpdir(), 'live-picture-said-'))
const said = path.join(work, 'said.txt')
const vectors = (...args) => spawnSync('node', [path.join(MODULE, 'scripts/generate-vectors.mjs'), '--hub', HUB, ...args], { stdio: 'inherit' }).status ?? 1

const tests = spawnSync('swift', ['test', ...process.argv.slice(2)], { cwd: MODULE, stdio: 'inherit', env: { ...process.env, LIVE_PICTURE_SAID: said } })
let hub = 0
if (HUB === undefined) console.log('SKIPPED: the vectors and the texts of a view against the hub, no HUB_DIR')
else hub = vectors('--check') || vectors('--said', said)
rmSync(work, { recursive: true, force: true })
let sdk = null
try {
  sdk = execFileSync('xcrun', ['--sdk', 'iphoneos', '--show-sdk-path'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
} catch {
  console.log('SKIPPED: the iPhone typecheck, no iphoneos SDK on this machine')
}
let phone = 0
if (sdk !== null) {
  const sources = PHONE_PARTS.flatMap((dir) => readdirSync(path.join(MODULES, dir)).filter((name) => name.endsWith('.swift')).map((name) => path.join(MODULES, dir, name)))
  phone = spawnSync('xcrun', ['--sdk', 'iphoneos', 'swiftc', '-typecheck', '-sdk', sdk, '-target', 'arm64-apple-ios16.0', '-swift-version', '5', ...sources], { stdio: 'inherit' }).status ?? 1
  console.log(phone === 0 ? 'iPhone typecheck: ok' : 'iPhone typecheck: FAILED')
}
process.exitCode = tests.status === 0 ? phone || hub : (tests.status ?? 1)
