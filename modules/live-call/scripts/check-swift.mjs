/**
 * Runs the Swift tests of this module on this Mac, with a server for the socket beside them. With `HUB_DIR`, a checkout
 * of the server, one more test makes a whole call to the bench.
 *
 *   [HUB_DIR=…] node modules/live-call/scripts/check-swift.mjs [arguments of `swift test`]
 */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startTestServer } from './test-server.mjs'

const SCRIPTS = path.dirname(fileURLToPath(import.meta.url))
const BENCH_READY_MS = 30_000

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
    cwd: path.resolve(SCRIPTS, '../ios'), stdio: 'inherit',
    env: { ...process.env, LIVE_CALL_SERVER: server.address, LIVE_CALL_AUTHORITY: server.authority, ...bench?.environment },
  })
  const [code] = await once(swift, 'exit')
  process.exitCode = code ?? 1
} finally {
  server.stop()
  await bench?.stop()
}
