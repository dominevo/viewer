/**
 * How long does one ES256 verification take? The check of a hub's proof has 20 ms on a phone.
 *
 *   node scripts/hub-proof-timing/time-verify.mjs --library <dir> [--vectors <file>] [--hermes <dir>]
 *
 * `--library`: a folder with `node_modules/@noble/curves`, the candidate to time; it need not be a dependency yet.
 * `--vectors`: `hub-proof-vectors.json`: the whole check of the app then runs every vector on the same engine.
 * `--hermes`: the `destroot` of a `hermes-engine` pod that holds a macOS build. The npm packages carry only the
 * compiler, so without it the engine of the phone is not timed. The bytecode is made as a release build makes it.
 *
 * "first" includes the tables the library makes on its first use; "median" is every later call.
 */
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const HERMESC = path.resolve(HERE, '../../node_modules/hermes-compiler/hermesc/osx-bin/hermesc')
const CHECK = path.resolve(HERE, '../../src/connection/hub-proof')
const RUNS = 60

const { values } = parseArgs({
  options: { library: { type: 'string' }, vectors: { type: 'string' }, hermes: { type: 'string' } },
})
if (values.library === undefined) {
  console.error('usage: time-verify.mjs --library <dir> [--vectors <file>] [--hermes <dir>]')
  process.exit(2)
}

/** A key made for this run, and one text of the length of a proof. */
function sample() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const message = Buffer.alloc(140, 'a')
  const signature = sign('sha256', message, { key: privateKey, dsaEncoding: 'ieee-p1363' })
  const point = publicKey.export({ type: 'spki', format: 'der' }).subarray(-65)
  return { message: [...message], signature: [...signature], point: [...point] }
}

const vectors = values.vectors === undefined ? null : JSON.parse(readFileSync(values.vectors, 'utf8'))

const entry = (data) => `
import { p256 } from '@noble/curves/nist.js'
import { checkHubProof } from ${JSON.stringify(path.join(CHECK, 'check.ts'))}
import { parseP256PublicKey } from ${JSON.stringify(path.join(CHECK, 'es256.ts'))}
const now = globalThis.__now ?? (() => performance.now())
const data = ${JSON.stringify(data)}
const bytes = (list) => Uint8Array.from(list)
const [message, signature, point] = [bytes(data.message), bytes(data.signature), bytes(data.point)]
const broken = Uint8Array.from(signature)
broken[40] ^= 1
const verify = (value) => p256.verify(value, message, point, { prehash: true, lowS: false })
const times = []
for (let i = 0; i < ${RUNS}; i += 1) {
  const start = now()
  if (!verify(signature)) throw new Error('a good signature was refused')
  times.push(now() - start)
}
if (verify(broken)) throw new Error('a bad signature was accepted')
const [first, ...later] = times
later.sort((a, b) => a - b)
const result = { first, median: later[later.length >> 1], worst: later[later.length - 1], agreed: 0, differing: [] }
globalThis.__result = JSON.stringify(result)
const vectors = ${JSON.stringify(vectors)}
const deps = {
  takeNonce: () => true,
  wallNow: () => 0,
  verify: async ({ publicKey, message, signature }) =>
    p256.verify(signature, message, publicKey.point, { prehash: true, lowS: false }) ? 'valid' : 'invalid',
}
// The bare engine has no timers. The check wants one for its time limit, which nothing here reaches.
globalThis.setTimeout ??= () => 0
globalThis.clearTimeout ??= () => undefined
const runVectors = async () => {
  for (const { name, key, asked, answer, accept } of vectors?.proofs ?? []) {
    const kept = parseP256PublicKey(vectors.publicKeys[key].publicKeySpki)
    const verdict = await checkHubProof({ asked, key: kept, body: JSON.stringify(answer) }, deps)
    if (verdict.ok === accept) result.agreed += 1
    else result.differing.push(name)
  }
  globalThis.__result = JSON.stringify(result)
}
runVectors().catch((error) => { globalThis.__result = JSON.stringify({ ...result, differing: [String(error)] }) })
`

const work = mkdtempSync(path.join(tmpdir(), 'verify-time-'))
try {
  const bundle = path.join(work, 'bundle.js')
  const { metafile } = await build({
    stdin: { contents: entry(sample()), resolveDir: path.resolve(values.library), loader: 'js' },
    bundle: true, minify: true, metafile: true, format: 'iife', target: 'es2020', outfile: bundle,
  })
  const size = Object.values(metafile.outputs)[0].bytes
  console.log(`library, check and vectors bundled, minified: ${(size / 1024).toFixed(1)} KB`)
  const show = (engine, line) => {
    const { first, median, worst, agreed, differing } = JSON.parse(line)
    console.log(`${engine}: first ${first.toFixed(1)} ms, median ${median.toFixed(1)} ms, worst later ${worst.toFixed(1)} ms`)
    if (vectors !== null) console.log(`${engine}: ${agreed} of ${vectors.proofs.length} vectors agree`)
    if (differing.length > 0) {
      console.error(differing.join('\n'))
      process.exitCode = 1
    }
  }
  const nodeRun = path.join(work, 'node.cjs')
  writeFileSync(nodeRun, `require(${JSON.stringify(bundle)}); setImmediate(() => console.log(globalThis.__result))`)
  show(`Node ${process.version}`, execFileSync(process.execPath, [nodeRun], { encoding: 'utf8' }))

  if (values.hermes === undefined) {
    console.log('Hermes: not timed (no --hermes)')
  } else {
    const pod = path.resolve(values.hermes)
    const frameworks = path.join(pod, 'Library/Frameworks/macosx')
    const host = path.join(work, 'host')
    execFileSync('clang++', [
      '-std=c++20', '-O2', '-I', path.join(pod, 'include'), '-F', frameworks, '-framework', 'hermesvm',
      `-Wl,-rpath,${frameworks}`, path.join(HERE, 'hermes-host.cpp'), '-o', host,
    ], { stdio: 'inherit' })
    const bytecode = path.join(work, 'bundle.hbc')
    execFileSync(HERMESC, ['-O', '-w', '-emit-binary', '-out', bytecode, bundle], { stdio: 'inherit' })
    show('Hermes', execFileSync(host, [bytecode], { encoding: 'utf8' }))
  }
} finally {
  rmSync(work, { recursive: true, force: true })
}
