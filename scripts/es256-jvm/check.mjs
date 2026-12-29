/**
 * Compile and run the checks of the Android half of `dominevo-device-key` verify() on this machine's JVM.
 *
 *   node scripts/es256-jvm/check.mjs [--vectors <hub-proof-vectors.json>]
 *
 * It takes `java` from the PATH and the Kotlin compiler that an Android build left in the Gradle cache; it downloads
 * nothing. The JVM's own provider does the arithmetic, not the one of a phone. `HUB_PROOF_VECTORS` also names the file.
 */
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ANDROID = path.join(ROOT, 'modules/dominevo-device-key/android/src')
const PACKAGE = 'java/expo/modules/dominevodevicekey'
const CACHE = path.join(process.env.GRADLE_USER_HOME ?? path.join(homedir(), '.gradle'), 'caches/modules-2/files-2.1')

const { values } = parseArgs({ options: { vectors: { type: 'string', default: process.env.HUB_PROOF_VECTORS } } })

const versionsOf = (artifact) => {
  const dir = path.join(CACHE, artifact)
  return existsSync(dir) ? readdirSync(dir).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })) : []
}

function jar(artifact, version) {
  const dir = path.join(CACHE, artifact, version)
  const name = `${path.basename(artifact)}-${version}.jar`
  const found = existsSync(dir) ? readdirSync(dir).map((hash) => path.join(dir, hash, name)).find(existsSync) : undefined
  return found ?? null
}

/** The newest compiler whose own libraries are in the cache too. */
function kotlin() {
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

/** Name, expected word and `key.signature.message` of each vector in the form of a proof: the others never get here. */
async function vectorArguments(file) {
  const { outputFiles } = await build({
    entryPoints: [path.join(ROOT, 'src/connection/hub-proof/wire.ts')],
    bundle: true, write: false, format: 'esm', platform: 'node',
  })
  const { HubProofSchema, hubProofText } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)
  const { publicKeys, proofs } = JSON.parse(readFileSync(file, 'utf8'))
  const rows = proofs.flatMap(({ name, key, asked, answer, verifies }) => {
    const parsed = HubProofSchema.safeParse(answer)
    if (!parsed.success) {
      if (verifies) throw new Error(`${name}: should verify, and is no proof`)
      return []
    }
    const message = Buffer.from(hubProofText({ ...asked, ...parsed.data })).toString('base64url')
    return [[name, verifies ? 'valid' : 'invalid', `${publicKeys[key].publicKeySpki}.${parsed.data.sig}.${message}`]]
  })
  console.log(`${proofs.length} vectors, ${proofs.length - rows.length} of them refused by their form`)
  return rows.flat()
}

const { version, compiler, stdlib } = kotlin()
const work = mkdtempSync(path.join(tmpdir(), 'es256-jvm-'))
try {
  const sources = [path.join(ANDROID, 'main', PACKAGE, 'Es256.kt'), path.join(ANDROID, 'test', PACKAGE, 'Es256Check.kt')]
  execFileSync('java', [
    '-cp', compiler.join(path.delimiter), 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler',
    '-no-stdlib', '-no-reflect', '-cp', stdlib, '-d', work, ...sources,
  ], { stdio: 'inherit' })
  console.log(`compiled with Kotlin ${version}`)
  const vectors = values.vectors === undefined ? [] : await vectorArguments(values.vectors)
  if (vectors.length === 0) console.log('no vectors: name their file with --vectors')
  execFileSync('java', ['-cp', [work, stdlib].join(path.delimiter), 'expo.modules.dominevodevicekey.Es256CheckKt', ...vectors], { stdio: 'inherit' })
} catch (error) {
  console.error(error instanceof Error ? error.message.split('\n')[0].slice(0, 200) : String(error))
  process.exitCode = 1
} finally {
  rmSync(work, { recursive: true, force: true })
}
