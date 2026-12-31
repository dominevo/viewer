/**
 * Compile and run the checks of the Android rules of `dominevo-media-device` on this machine's JVM.
 *
 *   node scripts/media-device-jvm/check.mjs
 *
 * It takes `java` from the PATH, the Kotlin compiler that an Android build left in the Gradle cache and the `android.jar`
 * of the installed SDK (for its constants only); it downloads nothing.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { kotlin } from '../es256-jvm/gradle-cache.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ANDROID = path.join(ROOT, 'modules/dominevo-media-device/android/src')
const PACKAGE = 'java/expo/modules/dominevomediadevice'

/** The newest platform of the SDK that has its jar. */
function androidJar() {
  const platforms = path.join(process.env.ANDROID_HOME ?? path.join(homedir(), 'Library/Android/sdk'), 'platforms')
  const names = existsSync(platforms) ? readdirSync(platforms).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })) : []
  const found = names.map((name) => path.join(platforms, name, 'android.jar')).find(existsSync)
  if (found === undefined) {
    console.error('no android.jar: install an Android SDK platform, or name it with ANDROID_HOME')
    process.exit(2)
  }
  return found
}

const { version, compiler, stdlib } = kotlin()
const work = mkdtempSync(path.join(tmpdir(), 'media-device-jvm-'))
try {
  const sources = [path.join(ANDROID, 'main', PACKAGE, 'MediaDeviceRules.kt'), path.join(ANDROID, 'test', PACKAGE, 'MediaDeviceChecks.kt')]
  execFileSync('java', [
    '-cp', compiler.join(path.delimiter), 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler',
    '-no-stdlib', '-no-reflect', '-cp', [stdlib, androidJar()].join(path.delimiter), '-d', work, ...sources,
  ], { stdio: 'inherit' })
  console.log(`compiled with Kotlin ${version}`)
  execFileSync('java', ['-cp', [work, stdlib].join(path.delimiter), 'expo.modules.dominevomediadevice.MediaDeviceChecksKt'], { stdio: 'inherit' })
} catch (error) {
  console.error(error instanceof Error ? error.message.split('\n')[0].slice(0, 200) : String(error))
  process.exitCode = 1
} finally {
  rmSync(work, { recursive: true, force: true })
}
