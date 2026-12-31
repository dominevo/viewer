/**
 * Runs the checks of the Android call pushes on this machine's JVM.
 *
 *   node modules/push-kit/scripts/check-kotlin.mjs
 *
 * As for `modules/live-call`: `java` from the PATH, the compiler and libraries an Android build left in the Gradle cache,
 * nothing downloaded. It compiles `callpush/` (which needs no Android) with the plain files of `live-call`. The sealed
 * form is checked against the vectors of the iPhone's tests.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { jar, kotlin } from '../../../scripts/es256-jvm/gradle-cache.mjs'

const MODULE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PUSH = 'java/expo/modules/dominevopushkit'
const LIVE = path.resolve(MODULE, '../live-call/android/src/main/java/expo/modules/dominevolivecall')

const kotlinIn = (dir, keep = () => true) =>
  readdirSync(dir).filter((name) => name.endsWith('.kt') && keep(name)).map((name) => path.join(dir, name))

const libraries = [
  jar('com.squareup.okhttp3/okhttp', '4.9.2'), jar('com.squareup.okio/okio', '2.9.0') ?? jar('com.squareup.okio/okio-jvm', '3.6.0'),
]
if (libraries.includes(null)) {
  console.error('no OkHttp in the Gradle cache: build the Android app once')
  process.exit(2)
}

const { compiler, stdlib } = kotlin()
const work = mkdtempSync(path.join(tmpdir(), 'push-kit-jvm-'))
try {
  const sources = [
    ...kotlinIn(LIVE, (name) => !/^(Webrtc|Android)/.test(name)),
    ...kotlinIn(path.join(MODULE, 'android/src/main', PUSH, 'callpush')),
    ...kotlinIn(path.join(MODULE, 'android/src/test', PUSH)),
  ]
  execFileSync('java', [
    '-cp', compiler.join(path.delimiter), 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', '-Werror', '-no-stdlib',
    '-no-reflect', '-cp', [stdlib, ...libraries].join(path.delimiter), '-d', work, ...sources,
  ], { stdio: 'inherit' })
  execFileSync('java', [
    '-cp', [work, stdlib, ...libraries].join(path.delimiter), 'expo.modules.dominevopushkit.CallPushChecksKt',
    path.join(MODULE, 'ios/Tests/Fixtures'),
  ], { stdio: 'inherit' })
} catch (error) {
  console.error(error instanceof Error ? error.message.split('\n')[0].slice(0, 200) : String(error))
  process.exitCode = 1
} finally {
  rmSync(work, { recursive: true, force: true })
}
