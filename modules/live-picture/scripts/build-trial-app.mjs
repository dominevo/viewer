/**
 * Builds the trial app of the simulator: this module's rules, layer and generated camera, with the protocol and the
 * carriers of live-call, as one module. It is no part of the app: another identifier, and nothing of it is linked there.
 *
 *   node modules/live-picture/scripts/build-trial-app.mjs --out <dir>
 *   xcrun simctl install <device> <dir>/LivePictureTrial.app
 *   xcrun simctl launch --console-pty <device> dev.livepicture.trial      # one line per codec, then it ends
 *
 * `SIMCTL_CHILD_TRIAL_SECONDS` and `SIMCTL_CHILD_TRIAL_JITTER_MS` set how long each view lasts and how uneven its way is.
 * `SIMCTL_CHILD_TRIAL_SOUND_AFTER` (seconds, 0 for at once) gives the camera a tone and prints each second how much of it
 * really came out; `…_SOUND_LAG_MS`: how long after its picture a frame of sound leaves; `…_STALL_MS`: the line stands so long every 4 s;
 * `…_SOUND_BURST_MS`: so much older sound comes at once with the first frame.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const MODULES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const { values } = parseArgs({ options: { out: { type: 'string' } } })
if (values.out === undefined) {
  console.error('name a folder: --out <dir>')
  process.exit(2)
}
const app = path.join(path.resolve(values.out), 'LivePictureTrial.app')
rmSync(app, { recursive: true, force: true })
mkdirSync(app, { recursive: true })

const run = (command, ...args) => execFileSync(command, args, { stdio: 'inherit' })
const sdk = execFileSync('xcrun', ['--sdk', 'iphonesimulator', '--show-sdk-path'], { encoding: 'utf8' }).trim()
const PARTS = ['live-call/ios/Core', 'live-call/ios/Carriers', 'live-picture/ios/Core', 'live-picture/ios/Render', 'live-picture/ios/Trial', 'live-picture/ios/Trial/App']
const sources = PARTS.flatMap((dir) => readdirSync(path.join(MODULES, dir)).filter((name) => name.endsWith('.swift')).map((name) => path.join(MODULES, dir, name)))
run('xcrun', '--sdk', 'iphonesimulator', 'clang', '-dynamiclib', '-target', 'arm64-apple-ios16.0-simulator', '-isysroot', sdk, '-framework', 'AudioToolbox', '-framework', 'CoreFoundation',
  '-install_name', '@executable_path/librendered.dylib', path.join(MODULES, 'live-picture/ios/Trial/App/RenderedSound.m'), '-o', path.join(app, 'librendered.dylib'))
run('codesign', '--force', '--sign', '-', path.join(app, 'librendered.dylib'))
run('xcrun', '--sdk', 'iphonesimulator', 'swiftc', '-O', '-sdk', sdk, '-target', 'arm64-apple-ios16.0-simulator', '-swift-version', '5',
  '-module-name', 'LivePictureTrial', ...sources, path.join(app, 'librendered.dylib'), '-o', path.join(app, 'LivePictureTrial'))
const info = {
  CFBundleIdentifier: 'dev.livepicture.trial', CFBundleExecutable: 'LivePictureTrial', CFBundleName: 'LivePictureTrial', CFBundlePackageType: 'APPL',
  CFBundleVersion: '1', CFBundleShortVersionString: '1', MinimumOSVersion: '16.0', UILaunchScreen: {},
  UIApplicationSceneManifest: {
    UIApplicationSupportsMultipleScenes: false,
    UISceneConfigurations: { UIWindowSceneSessionRoleApplication: [{ UISceneConfigurationName: 'Trial', UISceneDelegateClassName: 'TrialScene' }] },
  },
}
writeFileSync(path.join(app, 'Info.plist'), JSON.stringify(info))
run('plutil', '-convert', 'binary1', path.join(app, 'Info.plist'))
run('codesign', '--force', '--sign', '-', app)
console.log(app)
