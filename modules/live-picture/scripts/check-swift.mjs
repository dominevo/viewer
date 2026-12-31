/**
 * Runs the Swift tests of this module on this Mac, then type-checks what the phone gets (rules, layer, picture in
 * picture, trial) against the iPhone SDK, as one module with the protocol and carriers of live-call. The Expo view
 * (`ios/Module`) needs ExpoModulesCore and is checked by the app's own build.
 *
 *   node modules/live-picture/scripts/check-swift.mjs [arguments of `swift test`]
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const MODULE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MODULES = path.dirname(MODULE)
const PHONE_PARTS = ['live-call/ios/Core', 'live-call/ios/Carriers', 'live-picture/ios/Core', 'live-picture/ios/Render', 'live-picture/ios/Pip', 'live-picture/ios/Trial']

const tests = spawnSync('swift', ['test', ...process.argv.slice(2)], { cwd: MODULE, stdio: 'inherit' })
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
process.exitCode = tests.status === 0 ? phone : (tests.status ?? 1)
