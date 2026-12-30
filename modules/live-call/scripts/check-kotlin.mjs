/**
 * Compiles the Android half of this module and runs its checks on this machine's JVM.
 *
 *   node modules/live-call/scripts/check-kotlin.mjs [--webrtc <libwebrtc.jar> [--android <android.jar>]]
 *
 * It takes `java` from the PATH, and the Kotlin compiler and libraries that an Android build left in the Gradle cache;
 * it downloads nothing. The files that need Android or libwebrtc are compiled only with `--webrtc`, and not run.
 */
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { jar, kotlin } from '../../../scripts/es256-jvm/gradle-cache.mjs'
import { startTestServer } from './test-server.mjs'

const MODULE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGE = 'java/expo/modules/dominevolivecall'
/** Named after what it needs. */
const NEEDS_ANDROID = /^(Webrtc|Android)/
const SDK = process.env.ANDROID_HOME ?? path.join(homedir(), 'Library/Android/sdk')

const { values } = parseArgs({
  options: {
    webrtc: { type: 'string' },
    android: { type: 'string', default: path.join(SDK, 'platforms/android-36/android.jar') },
  },
})

const sourcesIn = (part) => {
  const dir = path.join(MODULE, 'android/src', part, PACKAGE)
  return readdirSync(dir).filter((name) => name.endsWith('.kt')).map((name) => path.join(dir, name))
}
/** The versions React Native brings into the app. */
const libraries = [
  jar('com.squareup.okhttp3/okhttp', '4.9.2'), jar('com.squareup.okio/okio', '2.9.0') ?? jar('com.squareup.okio/okio-jvm', '3.6.0'),
]
if (libraries.includes(null)) {
  console.error('no OkHttp in the Gradle cache: build the Android app once')
  process.exit(2)
}

const { version, compiler, stdlib } = kotlin()
function compile(sources, classpath, into) {
  execFileSync('java', [
    '-cp', compiler.join(path.delimiter), 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', '-Werror',
    '-no-stdlib', '-no-reflect', '-cp', [stdlib, ...classpath].join(path.delimiter), '-d', into, ...sources,
  ], { stdio: 'inherit' })
}

const work = mkdtempSync(path.join(tmpdir(), 'live-call-jvm-'))
try {
  const main = sourcesIn('main')
  if (values.webrtc !== undefined) {
    const jars = [values.webrtc, values.android]
    const missing = jars.find((file) => !existsSync(file))
    if (missing !== undefined) throw new Error(`not there: ${missing}`)
    compile(main, [...libraries, ...jars], path.join(work, 'android'))
    console.log('the files that need Android compile')
  }
  const plain = main.filter((file) => !NEEDS_ANDROID.test(path.basename(file)))
  compile([...plain, ...sourcesIn('test')], libraries, path.join(work, 'jvm'))
  console.log(`compiled with Kotlin ${version}`)
  const server = await startTestServer()
  try {
    const checks = spawn('java', [
      '-cp', [path.join(work, 'jvm'), stdlib, ...libraries].join(path.delimiter), 'expo.modules.dominevolivecall.CoreChecksKt',
      path.join(MODULE, 'vectors'), server.address, server.authority,
    ], { stdio: 'inherit' })
    const [code] = await once(checks, 'exit')
    process.exitCode = code ?? 1
  } finally {
    server.stop()
  }
} catch (error) {
  console.error(error instanceof Error ? error.message.split('\n')[0].slice(0, 200) : String(error))
  process.exitCode = 1
} finally {
  rmSync(work, { recursive: true, force: true })
}
