/**
 * Builds the trial app of the emulator from this module and the libwebrtc the app already has, with the tools of the
 * Android SDK alone. It is no part of the app: another identifier, and Gradle does not look in `src/trial`.
 *
 *   node modules/live-call/scripts/build-trial-apk.mjs --webrtc <unpacked AAR of libwebrtc> --out <dir>
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { jar, kotlin } from '../../../scripts/es256-jvm/gradle-cache.mjs'

const ANDROID = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../android/src')
const SDK = process.env.ANDROID_HOME ?? path.join(homedir(), 'Library/Android/sdk')
const TOOLS = path.join(SDK, 'build-tools/36.0.0')
const PLATFORM = path.join(SDK, 'platforms/android-36/android.jar')
const PACKAGE = 'java/expo/modules/dominevolivecall'
const ABI = 'arm64-v8a'

const { values } = parseArgs({ options: { webrtc: { type: 'string' }, out: { type: 'string' } } })
if (values.webrtc === undefined || values.out === undefined || !existsSync(values.webrtc)) {
  console.error('name the unpacked AAR and a folder: --webrtc <dir> --out <dir>')
  process.exit(2)
}
const work = path.join(path.resolve(values.out), 'apk')
rmSync(work, { recursive: true, force: true })
mkdirSync(path.join(work, 'lib', ABI), { recursive: true })

const run = (command, args, options = {}) => execFileSync(command, args, { stdio: 'inherit', ...options })
const { compiler, stdlib } = kotlin()
const libraries = [
  stdlib, path.join(values.webrtc, 'libs/libwebrtc.jar'), jar('com.squareup.okhttp3/okhttp', '4.9.2'),
  jar('com.squareup.okio/okio', '2.9.0') ?? jar('com.squareup.okio/okio-jvm', '3.6.0'),
]
const sources = ['main', 'trial'].flatMap((part) => {
  const dir = path.join(ANDROID, part, PACKAGE)
  return readdirSync(dir).filter((name) => name.endsWith('.kt')).map((name) => path.join(dir, name))
})
const classes = path.join(work, 'classes.jar')
run('java', ['-cp', compiler.join(path.delimiter), 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', '-no-stdlib', '-no-reflect',
  '-jvm-target', '17', '-cp', [...libraries, PLATFORM].join(path.delimiter), '-d', classes, ...sources])
run(path.join(TOOLS, 'd8'), ['--release', '--min-api', '26', '--lib', PLATFORM, '--output', work, classes, ...libraries])
cpSync(path.join(values.webrtc, 'jni', ABI), path.join(work, 'lib', ABI), { recursive: true })

const bare = path.join(work, 'bare.apk')
const apk = path.join(work, 'LiveCallTrial.apk')
run(path.join(TOOLS, 'aapt2'), ['link', '-I', PLATFORM, '--manifest', path.join(ANDROID, 'trial/AndroidManifest.xml'), '-o', bare])
run('zip', ['-q', '-r', bare, ...readdirSync(work).filter((name) => name.endsWith('.dex')), 'lib'], { cwd: work })
run(path.join(TOOLS, 'zipalign'), ['-f', '-p', '4', bare, apk])
// A key for this one build: the package is thrown away after the trial.
const keys = path.join(work, 'trial.keystore')
const pass = 'throwaway'
run('keytool', ['-genkeypair', '-keystore', keys, '-storepass', pass, '-alias', 'trial', '-keyalg', 'RSA', '-validity', '2', '-dname', 'CN=trial'], { stdio: 'ignore' })
run(path.join(TOOLS, 'apksigner'), ['sign', '--ks', keys, '--ks-pass', `pass:${pass}`, apk])
console.log(apk)
