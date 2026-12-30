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
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'
import { kotlin } from './gradle-cache.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ANDROID = path.join(ROOT, 'modules/dominevo-device-key/android/src')
const PACKAGE = 'java/expo/modules/dominevodevicekey'

const { values } = parseArgs({ options: { vectors: { type: 'string', default: process.env.HUB_PROOF_VECTORS } } })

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
