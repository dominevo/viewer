/**
 * The trial bench: a hub on this computer with one invented camera, for the sound of a call. No real hub, no real
 * camera, nothing is played here. It speaks with the hub's own code (session, carriers, channel door, talk sessions).
 *
 *   node modules/live-call/scripts/bench.mjs --hub <checkout of the server> [--out <dir>] [--voice <audio file>]
 *        [--port 8790] [--secure-port 8791] [--host <address in the certificate>] [--verbose]
 *
 * It gives a voice in a loop as AAC, 32 kHz mono, and writes what the phone says to `<out>/phone.ulaw`. It answers over
 * http and over https; `<out>/ca.der` is the authority of its certificate, for the test phone to trust.
 *
 *   POST /bench/ticket                                a one-shot ticket for the socket
 *   GET  /addon/stream-broker/live-ws?ticket=…        the socket, over TLS only
 *   POST /bench/channel        (offer) -> {answer}    a data channel, as `auth.openMediaChannel` answers it
 *   POST /addon/stream-broker/talk/42/session[?sid=…] the talk session, as the talk plane has it
 *   GET  /bench/report                                what happened, with times
 *
 * Whoever reaches it may use it: it has no login, so it belongs on a trial network and for the time of a trial.
 * Tickets, sessions and descriptions are never written.
 */
import { execFileSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, request as askInside } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { makeCertificate } from './certificate.mjs'
import { hubDir, importFromHub } from './hub-source.mjs'
import { withoutPictures } from './sound-only-hub.mjs'

const CAMERA = 42
const OWNER = 'bench'
const RATE = 32_000
const FRAME_SAMPLES = 1024
const PICTURE_EVERY_MS = 200
const BODY_MAX_BYTES = 16 * 1024

const { values: args } = parseArgs({
  options: {
    hub: { type: 'string' }, out: { type: 'string' }, voice: { type: 'string' }, host: { type: 'string' },
    port: { type: 'string', default: '8790' }, 'secure-port': { type: 'string', default: '8791' },
    verbose: { type: 'boolean', default: false },
  },
})
const out = path.resolve(args.out ?? mkdtempSync(path.join(tmpdir(), 'live-call-bench-')))
mkdirSync(out, { recursive: true })

const SB = './packages/addon-pipeline/src/stream-broker'
const hub = await importFromHub(hubDir(args.hub), `
  export { MediaConnections } from '${SB}/media-socket/media-connections.ts'
  export { WebSocketCarrier } from '${SB}/media-socket/web-socket-carrier.ts'
  export { MEDIA_SOCKET_DEFAULTS, SOCKET_MESSAGE_MAX_BYTES } from '${SB}/media-socket/limits.ts'
  export { createChannelDoor } from '${SB}/media-channel/channel-door.ts'
  export { ownAddresses } from '${SB}/media-channel/own-addresses.ts'
  export { loadWerift } from '${SB}/webrtc/session.ts'
  export { createTalkSessions, TalkOpenRefusedError } from '${SB}/talk/talk-sessions.ts'
  export { TalkLeases } from '${SB}/talk/talk-lease.ts'
  export { createTalkDesk } from '${SB}/talk/talk-desk.ts'
  export { aacLcConfig } from '${SB}/aac/audio-config.ts'
  export { systemClock } from '${SB}/media-session/session-clock.ts'
  export { MEDIA_SOCKET_ROUTE, MEDIA_SUBPROTOCOL } from './packages/types/src/media-protocol/index.ts'
  export { WebSocketServer } from 'ws'
`, { external: ['werift'] })

// ── What happened ────────────────────────────────────────────────────────────

const began = performance.now()
const steps = []
const counts = { soundFrames: 0, voiceFrames: 0, voiceToCamera: 0, picturesTakenOut: 0 }
const seen = new Set()
function step(what, details = {}) {
  const atMs = Math.round(performance.now() - began)
  steps.push({ atMs, what, ...details })
  console.log(`${String(atMs).padStart(7)} ms  ${what}${Object.entries(details).map(([key, value]) => `  ${key}=${value}`).join('')}`)
}
const firstOf = (connection, what) => {
  const key = `${connection} ${what}`
  if (seen.has(key)) return
  seen.add(key)
  step(what, { connection })
}
/** Names only: what a message carries stays where it is. */
const tellFor = (connection) => (who, message) => {
  if (typeof message === 'string') {
    const { t, reason, state } = JSON.parse(message)
    if (t === 'talk.ack') return firstOf(connection, 'hub: first talk.ack')
    return step(`${who}: ${t}`, { connection, ...(reason ? { reason } : {}), ...(state ? { state } : {}) })
  }
  if (message[0] === 6) counts.voiceFrames += 1
  if (message[0] === 4) counts.soundFrames += 1
  if (message[0] === 6) firstOf(connection, 'phone: first frame of voice')
  if (message[0] === 4) firstOf(connection, 'hub: first frame of sound')
  return undefined
}
const quiet = () => undefined
const loud = (level) => (message, extras) => console.log(`           [${level}] ${message} ${JSON.stringify(extras?.meta ?? {})}`)
const logger = {
  debug: quiet, info: args.verbose ? loud('info') : quiet, warn: loud('warn'), error: loud('error'), child: () => logger, withTags: () => logger,
}

// ── The camera ───────────────────────────────────────────────────────────────

function voiceFrames() {
  const aac = path.join(out, 'camera.aac')
  let source = args.voice === undefined ? null : ['-i', path.resolve(args.voice)]
  if (source === null && process.platform === 'darwin') {
    const spoken = path.join(out, 'camera.aiff')
    execFileSync('say', ['-o', spoken, 'Hello, I am at the door. One, two, three, four, five, six, seven, eight, nine, ten.'])
    source = ['-i', spoken]
  }
  source ??= ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=4']
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...source, '-vn', '-ac', '1', '-ar', String(RATE), '-c:a', 'aac', '-profile:a', 'aac_low', '-b:a', '32k', '-f', 'adts', aac])
  const bytes = execFileSync('ffmpeg', ['-v', 'error', '-i', aac, '-c', 'copy', '-f', 'adts', '-'], { maxBuffer: 2 ** 28 })
  const frames = []
  for (let at = 0; at + 7 <= bytes.length;) {
    const size = ((bytes[at + 3] & 3) << 11) | (bytes[at + 4] << 3) | (bytes[at + 5] >> 5)
    const head = (bytes[at + 1] & 1) === 1 ? 7 : 9
    if (bytes[at] !== 0xff || size <= head) throw new Error('not ADTS')
    frames.push(Uint8Array.from(bytes.subarray(at + head, at + size)))
    at += size
  }
  return frames
}
const camera = voiceFrames()
const config = hub.aacLcConfig({ sampleRate: RATE, channels: 1 })
/** One black picture, a whole one each time: the session of today needs some. */
const picture = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=64x64', '-frames:v', '1', '-c:v', 'libx264', '-profile:v', 'baseline', '-f', 'h264', '-'])
const durationMs = (FRAME_SAMPLES * 1000) / RATE

/** Calls `run(n)` on time, however late the timers of Node are. */
function every(ms, run) {
  const from = hub.systemClock.now()
  let count = 0
  const timer = setInterval(() => {
    while (from + (count + 1) * ms <= hub.systemClock.now()) {
      run(count, from + count * ms)
      count += 1
    }
  }, 5)
  return () => clearInterval(timer)
}

function attach(handlers) {
  let phase = 'waiting-keyframe'
  const handle = {
    get phase() { return phase },
    close() {
      phase = 'closed'
      stop()
    },
  }
  let isStarted = false
  const stop = every(PICTURE_EVERY_MS, (count) => {
    if (phase === 'closed') return
    const start = { run: 1, source: 'next-keyframe', codec: 'h264', reordering: 'none', reorderingBasis: 'pictures', parameterSets: 'in-band' }
    if (!isStarted) {
      isStarted = true
      phase = 'live'
      handlers.onStart(start, handle)
    }
    counts.picturesTakenOut += 1
    handlers.onUnit({ data: picture, keyframe: true, mediaMs: count * PICTURE_EVERY_MS, burst: count === 0 }, handle)
    if (count === 0) handlers.onAttached?.({ ...start, requestedMs: 0, burstUnits: 1, burstBytes: picture.length, burstMs: 0, waitedMs: 0, drainMs: 0, skippedUnits: 0 })
  })
  return handle
}
const sound = () => ({
  listen(listener) {
    const stop = every(durationMs, (count, heardAtMs) => {
      listener.onFrame({ data: camera[count % camera.length], config, heardAtMs, durationMs })
    })
    return { ready: Promise.resolve(), held: () => [], close: stop }
  },
  release: quiet,
})
const live = {
  open: async () => ({
    ok: true, attach, release: quiet, sound: sound(),
    opened: { profiles: ['low'], served: 'low', codecPath: 'as-is', reduced: null, audio: true, talk: true, recorded: false },
  }),
}

// ── The speaker of the camera: a file ────────────────────────────────────────

const phoneFile = path.join(out, 'phone.ulaw')
writeFileSync(phoneFile, '')
const intercom = {
  hasIntercom: async () => true,
  getStatus: async () => ({ ability: { codecs: ['g711ulaw'] } }),
  startTalkSession: async () => randomUUID(),
  async pushTalkAudio({ audioBase64 }) {
    counts.voiceToCamera += 1
    appendFileSync(phoneFile, Buffer.from(audioBase64, 'base64'))
    return { accepted: true }
  },
  endTalkSession: async () => step('camera: speaker given back'),
}
const talks = hub.createTalkSessions({ logger, intercom, leases: new hub.TalkLeases() })

// ── The hub ──────────────────────────────────────────────────────────────────

const settings = () => ({ ...hub.MEDIA_SOCKET_DEFAULTS, enabled: true })
const connections = new hub.MediaConnections({
  settings, logger, openerFor: () => live,
  talkFor: () => hub.createTalkDesk({ sessions: () => talks, hasIntercom: intercom.hasIntercom }, OWNER, logger),
})
const start = connections.start.bind(connections)
connections.start = (caller, carrierOf) => {
  step('carrier open', { connection: caller.connectionId })
  return start(caller, withoutPictures(carrierOf, tellFor(caller.connectionId)))
}
let callers = 0
const callerOf = () => {
  callers += 1
  const cameras = new Set([CAMERA])
  return {
    connectionId: String(callers), userId: 'bench', credentialKey: OWNER, username: 'bench', place: 'app',
    reach: { live: cameras, recordings: new Set(), clips: new Set(), talk: cameras },
  }
}

/** The addon's side of the door. Its answer stays open for as long as the channel does, so the hub is between. */
const door = hub.createChannelDoor({ logger, connections, settings, callerOf, werift: hub.loadWerift, addresses: hub.ownAddresses })
const inside = createServer((req, res) => void door.offer(req, res))
inside.listen(0, '127.0.0.1')
await once(inside, 'listening')
async function openChannel(offer) {
  const asked = askInside({ host: '127.0.0.1', port: inside.address().port, method: 'POST', headers: { 'content-length': Buffer.byteLength(offer) } })
  asked.end(offer)
  const [answer] = await once(asked, 'response')
  const [line] = await once(createInterface({ input: answer }), 'line')
  answer.resume()
  return { status: answer.statusCode, body: line }
}

const tickets = new Set()
const REFUSED_WITH = { busy: 409, 'session-gone': 410, 'talk-unsupported': 404, 'source-unavailable': 503 }
async function openTalk(sid) {
  try {
    const session = await talks.open({ deviceId: CAMERA, owner: OWNER, sid })
    step(sid === null ? 'talk session opened' : 'talk session renewed')
    return { status: 201, body: JSON.stringify({ sid: session.sid }) }
  } catch (error) {
    if (!(error instanceof hub.TalkOpenRefusedError)) throw error
    step('talk session refused', { reason: error.reason })
    return { status: REFUSED_WITH[error.reason], body: JSON.stringify({ reason: error.reason }) }
  }
}
async function answerTo(req, body) {
  const url = new URL(req.url, 'http://bench')
  switch (`${req.method} ${url.pathname}`) {
    case 'POST /bench/ticket': {
      const ticket = randomBytes(24).toString('base64url')
      tickets.add(ticket)
      step('ticket given')
      return { status: 200, body: JSON.stringify({ ticket }) }
    }
    case 'POST /bench/channel':
      step('offer came', { sections: body.match(/^m=.*$/gm)?.map((line) => line.split(' ')[0]).join(',') ?? 'none', characters: body.length })
      return openChannel(body)
    case `POST /addon/stream-broker/talk/${CAMERA}/session`: return openTalk(url.searchParams.get('sid'))
    case 'GET /bench/report': return { status: 200, body: JSON.stringify({ steps, counts, connections: connections.size }) }
    default: return { status: 404, body: '{}' }
  }
}
async function serve(req, res) {
  try {
    const chunks = []
    let bytes = 0
    for await (const chunk of req) {
      bytes += chunk.length
      if (bytes > BODY_MAX_BYTES) return void res.writeHead(413).end()
      chunks.push(chunk)
    }
    const { status, body } = await answerTo(req, Buffer.concat(chunks).toString('utf8'))
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(body)
  } catch (error) {
    step('request failed', { error: error instanceof Error ? error.name : 'unknown' })
    if (!res.headersSent) res.writeHead(500)
    res.end()
  }
}

const sockets = new hub.WebSocketServer({
  noServer: true, clientTracking: false, maxPayload: hub.SOCKET_MESSAGE_MAX_BYTES, perMessageDeflate: false, autoPong: false,
  handleProtocols: () => hub.MEDIA_SUBPROTOCOL,
})
function upgrade(req, socket, head) {
  socket.on('error', () => step('socket broke'))
  const url = new URL(req.url, 'https://bench')
  const isMine = url.pathname === `/addon/${hub.MEDIA_SOCKET_ROUTE.addonId}/${hub.MEDIA_SOCKET_ROUTE.prefix}`
  if (!isMine || !tickets.delete(url.searchParams.get('ticket') ?? '')) {
    step('socket refused')
    return void socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
  }
  const caller = callerOf()
  if (connections.reserve(caller) !== null) return void socket.destroy()
  socket.once('close', () => {
    connections.free(caller.connectionId)
    step('socket closed', { connection: caller.connectionId })
  })
  return sockets.handleUpgrade(req, socket, head, (ws) => connections.start(caller, (events) => new hub.WebSocketCarrier(ws, events)))
}

const [address = '127.0.0.1'] = hub.ownAddresses()
const names = [...new Set(['127.0.0.1', 'localhost', address, ...(args.host === undefined ? [] : [args.host])])]
const { key, cert } = makeCertificate(out, names)
const plain = createServer((req, res) => void serve(req, res))
// As at the hub: the socket needs TLS.
plain.on('upgrade', (_, socket) => {
  step('a socket without TLS was asked for')
  socket.destroy()
})
const secure = createSecureServer({ key, cert }, (req, res) => void serve(req, res))
secure.on('upgrade', upgrade)
plain.listen(Number(args.port))
secure.listen(Number(args['secure-port']))
await Promise.all([once(plain, 'listening'), once(secure, 'listening')])
step('bench ready', { http: `http://${address}:${plain.address().port}`, https: `https://${address}:${secure.address().port}`, out, frames: camera.length })

let isStopping = false
async function stop() {
  if (isStopping) return
  isStopping = true
  connections.stop()
  await talks.dispose()
  writeFileSync(path.join(out, 'report.json'), JSON.stringify({ steps, counts }, null, 1))
  process.exit(0)
}
process.on('SIGINT', () => void stop())
process.on('SIGTERM', () => void stop())
