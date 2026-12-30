/** What an Android build left in the Gradle cache: the Kotlin compiler and libraries, for checks on a plain JVM. */
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const CACHE = path.join(process.env.GRADLE_USER_HOME ?? path.join(homedir(), '.gradle'), 'caches/modules-2/files-2.1')

export const versionsOf = (artifact) => {
  const dir = path.join(CACHE, artifact)
  return existsSync(dir) ? readdirSync(dir).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })) : []
}

/** One jar the cache has, or `null`. */
export function jar(artifact, version) {
  const dir = path.join(CACHE, artifact, version)
  const name = `${path.basename(artifact)}-${version}.jar`
  const found = existsSync(dir) ? readdirSync(dir).map((hash) => path.join(dir, hash, name)).find(existsSync) : undefined
  return found ?? null
}

/** The newest compiler whose own libraries are in the cache too. */
export function kotlin() {
  const beside = ['kotlin-compiler-embeddable', 'kotlin-stdlib', 'kotlin-script-runtime', 'kotlin-daemon-embeddable']
  const others = ['org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm', 'org.jetbrains.kotlin/kotlin-reflect', 'org.jetbrains/annotations']
  const shared = others.map((artifact) => versionsOf(artifact).map((version) => jar(artifact, version)).find(Boolean))
  for (const version of versionsOf('org.jetbrains.kotlin/kotlin-compiler-embeddable')) {
    const own = beside.map((name) => jar(`org.jetbrains.kotlin/${name}`, version))
    if (own.every(Boolean) && shared.every(Boolean)) return { version, compiler: [...own, ...shared], stdlib: own[1] }
  }
  console.error('no Kotlin compiler in the Gradle cache: build the Android app once')
  process.exit(2)
}
