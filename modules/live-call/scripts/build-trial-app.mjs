/**
 * Builds the trial app of the simulator from this module and the libwebrtc the app already has. It is no part of the
 * app: another identifier, and nothing of it is linked there.
 *
 *   node modules/live-call/scripts/build-trial-app.mjs --webrtc <…/ios-arm64_x86_64-simulator/WebRTC.framework> --out <dir>
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const IOS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../ios')
const { values } = parseArgs({ options: { webrtc: { type: 'string' }, out: { type: 'string' } } })
if (values.webrtc === undefined || values.out === undefined || !existsSync(values.webrtc)) {
  console.error('name the framework and a folder: --webrtc <WebRTC.framework> --out <dir>')
  process.exit(2)
}
const app = path.join(path.resolve(values.out), 'LiveCallTrial.app')
const frameworks = path.join(app, 'Frameworks')
rmSync(app, { recursive: true, force: true })
mkdirSync(frameworks, { recursive: true })
cpSync(values.webrtc, path.join(frameworks, 'WebRTC.framework'), { recursive: true })

const run = (command, ...args) => execFileSync(command, args, { stdio: 'inherit' })
const sdk = execFileSync('xcrun', ['--sdk', 'iphonesimulator', '--show-sdk-path'], { encoding: 'utf8' }).trim()
const target = ['-target', 'arm64-apple-ios16.0-simulator', '-F', frameworks]
const watch = path.join(frameworks, 'AudioWatch.dylib')
run('xcrun', '--sdk', 'iphonesimulator', 'clang', '-dynamiclib', '-fobjc-arc', '-fmodules', '-Wall', '-Werror', '-isysroot', sdk, ...target,
  '-install_name', '@rpath/AudioWatch.dylib', path.join(IOS, 'Trial/App/AudioWatch.m'), '-o', watch)
const sources = ['Core', 'Carriers', 'WebRTC', 'Trial', 'Trial/App']
  .flatMap((dir) => readdirSync(path.join(IOS, dir)).filter((name) => name.endsWith('.swift')).map((name) => path.join(IOS, dir, name)))
run('xcrun', '--sdk', 'iphonesimulator', 'swiftc', '-sdk', sdk, ...target, '-swift-version', '5', '-module-name', 'LiveCallTrial', '-framework', 'WebRTC',
  '-Xlinker', '-rpath', '-Xlinker', '@executable_path/Frameworks', watch, ...sources, '-o', path.join(app, 'LiveCallTrial'))
const info = {
  CFBundleIdentifier: 'dev.livecall.trial', CFBundleExecutable: 'LiveCallTrial', CFBundleName: 'LiveCallTrial', CFBundlePackageType: 'APPL',
  CFBundleVersion: '1', CFBundleShortVersionString: '1', MinimumOSVersion: '16.0', UILaunchScreen: {},
  NSAppTransportSecurity: { NSAllowsLocalNetworking: true }, NSLocalNetworkUsageDescription: 'The trial bench.',
  NSMicrophoneUsageDescription: 'Only the control of the trial.',
}
writeFileSync(path.join(app, 'Info.plist'), JSON.stringify(info))
run('plutil', '-convert', 'binary1', path.join(app, 'Info.plist'))
for (const part of [path.join(frameworks, 'WebRTC.framework'), watch, app]) run('codesign', '--force', '--sign', '-', part)
console.log(app)
