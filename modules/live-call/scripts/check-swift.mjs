/**
 * Runs the Swift tests of this module on this Mac, with a server for the socket beside them. With `HUB_DIR`, a checkout
 * of the server, one more test makes a whole call to the bench. The tests are built for this Mac, so what is only of
 * iPhone is then type-checked against the iPhone SDK, when there is one.
 *
 *   [HUB_DIR=…] node modules/live-call/scripts/check-swift.mjs [arguments of `swift test`]
 */
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startTestServer } from './test-server.mjs'

const SCRIPTS = path.dirname(fileURLToPath(import.meta.url))
const BENCH_READY_MS = 30_000
const IOS = path.resolve(SCRIPTS, '../ios')
/** What needs no libwebrtc, as one module. */
const PHONE_PARTS = ['Core', 'Carriers', 'Call', 'Audio']

/** The exit code of the type check, `0` also when it is skipped. */
async function typecheckForPhone() {
  let sdk
  try {
    sdk = execFileSync('xcrun', ['--sdk', 'iphoneos', '--show-sdk-path'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    console.log('SKIPPED: the iPhone typecheck, no iphoneos SDK on this machine')
    return 0
  }
  const sources = PHONE_PARTS.flatMap((dir) => readdirSync(path.join(IOS, dir)).filter((name) => name.endsWith('.swift')).map((name) => path.join(IOS, dir, name)))
  const swiftc = spawn('xcrun', ['--sdk', 'iphoneos', 'swiftc', '-typecheck', '-sdk', sdk, '-target', 'arm64-apple-ios16.0', '-swift-version', '5', ...sources], { stdio: 'inherit' })
  const [code] = await once(swiftc, 'exit')
  console.log(code === 0 ? 'iPhone typecheck: ok' : 'iPhone typecheck: FAILED')
  return code ?? 1
}

async function startBench() {
  const out = mkdtempSync(path.join(tmpdir(), 'live-call-bench-'))
  const bench = spawn('node', [path.join(SCRIPTS, 'bench.mjs'), '--out', out, '--port', '0', '--secure-port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] })
  let said = ''
  const address = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the bench did not start')), BENCH_READY_MS)
    bench.once('exit', () => reject(new Error('the bench ended')))
    bench.stdout.on('data', (chunk) => {
      said += chunk
      const port = said.match(/https=https:\/\/\S+:(\d+)/)?.[1]
      if (port === undefined) return
      clearTimeout(timer)
      resolve(`https://127.0.0.1:${port}`)
    })
  })
  return {
    environment: { LIVE_CALL_BENCH: address, LIVE_CALL_BENCH_AUTHORITY: path.join(out, 'ca.der') },
    async stop() {
      const ended = once(bench, 'exit')
      bench.kill()
      await ended
      rmSync(out, { recursive: true, force: true })
    },
  }
}

const server = await startTestServer()
const bench = process.env.HUB_DIR === undefined ? null : await startBench()
try {
  const swift = spawn('swift', ['test', ...process.argv.slice(2)], {
    cwd: IOS, stdio: 'inherit',
    env: { ...process.env, LIVE_CALL_SERVER: server.address, LIVE_CALL_AUTHORITY: server.authority, ...bench?.environment },
  })
  const [code] = await once(swift, 'exit')
  const phoneCode = await typecheckForPhone()
  process.exitCode = code === 0 ? phoneCode : (code ?? 1)
} finally {
  server.stop()
  await bench?.stop()
}
