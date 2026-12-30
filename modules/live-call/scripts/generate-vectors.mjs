/**
 * Writes `vectors/protocol.json`, which the Swift and the Kotlin tests read. Every expected value comes out of the
 * hub's own TypeScript: a change of the protocol there shows up as a failing test here.
 *
 *   node modules/live-call/scripts/generate-vectors.mjs --hub <checkout of the server> [--check]
 *
 * `--check` writes nothing, and fails when the file is not what the hub's code says now.
 */
import { Buffer } from 'node:buffer'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { hubDir, importFromHub } from './hub-source.mjs'

const { values: args } = parseArgs({ options: { hub: { type: 'string' }, check: { type: 'boolean', default: false } } })
const FILE = fileURLToPath(new URL('../vectors/protocol.json', import.meta.url))

const hub = await importFromHub(hubDir(args.hub), `
  export * from './packages/types/src/media-protocol/index.ts'
  export { featuresKnownBy } from './packages/types/src/media-protocol/hub-messages.ts'
  export { toMuLaw } from './packages/ui-library/src/media-player/talk/mu-law.ts'
  export { decodeUlawToS16le } from './packages/addon-pipeline/src/stream-broker/talk/g711-ulaw.ts'
  export { VOICE_FRAME_MAX_BYTES, VOICE_LATE_MAX_MS } from './packages/addon-pipeline/src/stream-broker/media-session/voice-intake.ts'
`)

const hex = (bytes) => Buffer.from(bytes).toString('hex')
const bytesOf = (text) => new Uint8Array(Buffer.from(text, 'hex'))
const filled = (length, first = 1) => Uint8Array.from({ length }, (_, at) => (first + at) & 0xff)

// ── Voice: what a phone writes ───────────────────────────────────────────────

const voice = [
  ['the first frame of a talk', { seq: 0, timeMs: 0, stream: 1 }, filled(320)],
  ['a short last frame', { seq: 7, timeMs: 280, stream: 65_535 }, filled(1)],
  ['the counters go round', { seq: 2 ** 32 + 5, timeMs: 2 ** 32 + 40, stream: 2 }, filled(320, 9)],
  ['the largest counters', { seq: 2 ** 32 - 1, timeMs: 2 ** 32 - 1, stream: 2 }, filled(3)],
].map(([name, at, payload]) => ({
  name, ...at, payload: hex(payload),
  message: hex(hub.encodeMediaMessage({ kind: 'voice', epoch: 0, run: 0, ...at }, payload)),
}))

// ── Binary messages: what a phone reads ──────────────────────────────────────

const header = { seq: 258, timeMs: 66_051, epoch: 3, run: 4, stream: 5 }
const written = (kind, payload, flags = {}) => hub.encodeMediaMessage({ kind, ...header, flags }, payload)
const changed = (bytes, at, ...values) => {
  const copy = Uint8Array.from(bytes)
  copy.set(values, at)
  return copy
}
const frame = written('audio-frame', filled(24))
const longer = (extra) => {
  const bytes = new Uint8Array(frame.length + extra)
  bytes.set(frame.subarray(0, 20))
  bytes.set(frame.subarray(20), 20 + extra)
  return changed(bytes, 2, 0, 20 + extra)
}
const oversize = (payloadBytes) => {
  const bytes = new Uint8Array(20 + payloadBytes)
  bytes.set(frame.subarray(0, 20))
  return bytes
}
const read = [
  ['a frame of sound', frame],
  ['a frame after a jump', written('audio-frame', filled(24), { discontinuity: true })],
  ['a config of sound', written('audio-config', filled(20))],
  ['a picture, which a call does not use', written('video-unit', filled(24), { keyframe: true, burst: true })],
  ['a still', written('still', filled(24), { still: true })],
  ['a voice', written('voice', filled(24))],
  ['a longer header of a later version', longer(6)],
  ['flag bits of a later version', changed(frame, 1, 0xe2)],
  ['filler, kind 7', hub.encodeMediaFiller(5, filled(40))],
  ['kind 0', changed(frame, 0, 0)],
  ['kind 200', changed(frame, 0, 200)],
  ['nothing at all', new Uint8Array(0)],
  ['a header that is cut', frame.subarray(0, 19)],
  ['a header length below the fixed one', changed(frame, 2, 0, 19)],
  ['a header length beyond the message', changed(frame, 2, 0, 200)],
  ['a header length of 65535', changed(frame, 2, 255, 255)],
  ['no payload', frame.subarray(0, 20)],
  ['stream 0', changed(frame, 18, 0, 0)],
  ['a piece of a kind that never travels in pieces', changed(frame, 1, 16)],
  ['the largest frame of sound', oversize(8 * 1024)],
  ['a frame of sound that is too large', oversize(8 * 1024 + 1)],
  ['a config of sound that is too large', changed(oversize(1025), 0, 3)],
  ['a message over the size of the carrier', changed(oversize(60 * 1024 - 19), 0, 2)],
].map(([name, bytes]) => {
  const answer = hub.decodeMediaMessage(bytes)
  const end = bytes.findLastIndex((byte) => byte !== 0) + 1
  return {
    // The payload is the end of the message; the zeros at its end are only counted.
    name, message: hex(bytes.subarray(0, end)), zeros: bytes.length - end,
    ...(answer.ok
      ? { header: answer.value.header, payloadBytes: answer.value.payload.length }
      : { refused: answer.reason }),
  }
})

// ── The config of sound ──────────────────────────────────────────────────────

const aac = { codec: 'aac', channels: 1, sampleRate: 32_000, codecString: 'mp4a.40.2', specificConfig: bytesOf('1288') }
const config = hub.encodeAudioConfig(aac)
const audioConfig = [
  ['AAC-LC, 32 kHz, mono', config],
  ['AAC-LC, 48 kHz, stereo', hub.encodeAudioConfig({ ...aac, channels: 2, sampleRate: 48_000, specificConfig: bytesOf('1190') })],
  ['HE-AAC, 16 kHz', hub.encodeAudioConfig({ ...aac, sampleRate: 16_000, codecString: 'mp4a.40.5', specificConfig: bytesOf('2c0a8800') })],
  ['fields of a later version behind it', Uint8Array.from([...config, 1, 2, 3])],
  ['nothing', new Uint8Array(0)],
  ['cut in its fixed part', config.subarray(0, 7)],
  ['cut in the codec string', config.subarray(0, 12)],
  ['cut in the decoder config', config.subarray(0, config.length - 1)],
  ['another codec', changed(config, 0, 2)],
  ['no channel', changed(config, 1, 0)],
  ['nine channels', changed(config, 1, 9)],
  ['no codec string', changed(config, 2, 0)],
  ['no decoder config', changed(config, 3, 0)],
  ['no rate', changed(config, 4, 0, 0, 0, 0)],
  ['a rate over 192 kHz', changed(config, 4, 0, 2, 0xee, 1)],
  ['a space in the codec string', changed(config, 10, 0x20)],
  ['a codec string that is not ASCII', changed(config, 10, 0xc3)],
].map(([name, bytes]) => {
  const answer = hub.decodeAudioConfig(bytes)
  if (!answer.ok) return { name, bytes: hex(bytes), refused: answer.reason }
  const { specificConfig, ...value } = answer.value
  return { name, bytes: hex(bytes), config: { ...value, specificConfig: hex(specificConfig) } }
})

// ── Text of the hub ──────────────────────────────────────────────────────────

/** The words a call reads. `sound-only` is ahead of the hub: its list does not have it yet. */
const CALL_FEATURES = ['sound', 'talk', 'sound-only']
const callFeatures = hub.featuresKnownBy(CALL_FEATURES)
/** The messages a call reads, and of each the fields it uses. Any other one is skipped, like one of a later version. */
const USED = {
  welcome: (message, sent) => {
    const words = callFeatures.safeParse(sent.features)
    return { streams: message.limits.streams, features: words.success ? words.data : [] }
  },
  pong: ({ id }) => ({ id }),
  bye: ({ reason }) => ({ reason }),
  opened: ({ stream, audio, talk }) => ({ stream, audio, talk }),
  refused: ({ stream, command, reason, retryAfterS = null }) => ({ stream, command, reason, retryAfterS }),
  state: ({ stream, state }) => ({ stream, state }),
  ended: ({ stream, reason }) => ({ stream, reason }),
  audio: ({ stream, on, reason }) => ({ stream, on, reason }),
  'talk.started': ({ stream }) => ({ stream }),
  'talk.refused': ({ stream, reason }) => ({ stream, reason }),
  'talk.ack': ({ stream, seq }) => ({ stream, seq }),
  'talk.ended': ({ stream, reason }) => ({ stream, reason }),
}
const opened = {
  t: 'opened', stream: 1, profiles: ['low'], served: 'low', codecPath: 'as-is', reduced: null,
  audio: true, talk: true, recorded: false,
}
const refusal = { t: 'refused', stream: 1, command: 'open', reason: 'busy', fallback: false }
const longText = (chars) => `{"t":"pong","id":1,"x":"${'x'.repeat(chars - 26)}"}`
/** So that the file stays small: `§` stands for so many x. */
const shortened = (text) => {
  const [run = ''] = /x{100,}/.exec(text) ?? []
  return run === '' ? { text } : { text: text.replace(run, '§'), x: run.length }
}
/** A phone reads on a thread with a small stack, so it refuses a text that is nested deeper than this. */
const TEXT_DEPTH_MAX = 64
/** A pong with arrays inside, `levels` deep with its own braces. */
const nested = (levels, first = '') =>
  `{"t":"pong","id":1,${first}"x":${'['.repeat(levels - 1)}${']'.repeat(levels - 1)}}`
const depthOf = (text) => {
  let depth = 0
  let deepest = 0
  for (const [token] of text.matchAll(/"(?:\\.|[^"\\])*"|[[\]{}]/g)) {
    if (token === '[' || token === '{') deepest = Math.max(deepest, ++depth)
    if (token === ']' || token === '}') depth -= 1
  }
  return deepest
}
const hubText = [
  ['a welcome', { t: 'welcome', limits: { streams: 16 }, features: ['auto', 'sound', 'talk'] }],
  ['a welcome with sound alone', { t: 'welcome', limits: { streams: 4 }, features: ['sound', 'a-later-word', 'sound-only', 'talk'] }],
  ['a welcome of a hub from before there were features', { t: 'welcome', limits: { streams: 1 } }],
  ['features that are no list', { t: 'welcome', limits: { streams: 1 }, features: 'sound' }],
  ['a feature that is no word', { t: 'welcome', limits: { streams: 1 }, features: ['sound', 7] }],
  ['a welcome without limits', { t: 'welcome' }],
  ['no stream allowed', { t: 'welcome', limits: { streams: 0 } }],
  ['half a stream', { t: 'welcome', limits: { streams: 1.5 } }],
  ['a pong', { t: 'pong', id: 4_294_967_295 }],
  ['a pong over 32 bits', { t: 'pong', id: 4_294_967_296 }],
  ['a pong below zero', { t: 'pong', id: -1 }],
  ['a goodbye', { t: 'bye', reason: 'access-changed' }],
  ['a goodbye with a word of a later version', { t: 'bye', reason: 'moon-phase' }],
  ['a goodbye with an empty word', { t: 'bye', reason: '' }],
  ['a goodbye with a word that is too long', { t: 'bye', reason: 'x'.repeat(65) }],
  ['an opened stream', opened],
  ['an opened stream that is silent', { ...opened, audio: false, talk: false }],
  ['opened with a word instead of yes', { ...opened, audio: 'yes' }],
  ['opened on stream 0', { ...opened, stream: 0 }],
  ['opened on stream 65536', { ...opened, stream: 65_536 }],
  ['a refusal', { ...refusal, retryAfterS: 12 }],
  ['a refusal without a time', refusal],
  ['a refusal with a time that is none', { ...refusal, retryAfterS: 'soon' }],
  ['a refusal with a word of a later version', { ...refusal, reason: 'moon-phase' }],
  ['a refusal of nothing', { ...refusal, command: '' }],
  ['waking', { t: 'state', stream: 1, state: 'waking' }],
  ['a state of a later version', { t: 'state', stream: 1, state: 'dreaming' }],
  ['a stream that ended', { t: 'ended', stream: 1, reason: 'source-lost', fallback: false }],
  ['sound comes', { t: 'audio', stream: 1, on: true, reason: null }],
  ['no sound, and why', { t: 'audio', stream: 1, on: false, reason: 'no-track' }],
  ['sound without the field of its reason', { t: 'audio', stream: 1, on: true }],
  ['talk started', { t: 'talk.started', stream: 1 }],
  ['talk refused', { t: 'talk.refused', stream: 1, reason: 'busy' }],
  ['talk heard', { t: 'talk.ack', stream: 1, seq: 41 }],
  ['talk ended', { t: 'talk.ended', stream: 1, reason: 'silence' }],
  ['a number as text', { t: 'talk.ack', stream: 1, seq: '41' }],
  ['a yes as a number', { t: 'pong', id: true }],
  ['a run, which a call does not use', { t: 'run', stream: 1, run: 1, source: 'live', atMs: 5, rate: 1, ptsBase: 0 }],
  ['a message of a later version', { t: 'moon', phase: 1 }],
  ['no name', { stream: 1 }],
  ['an empty name', { t: '' }],
  ['a name that is a number', { t: 5 }],
  ['a list', []],
  ['nothing', '', true],
  ['half an object', '{"t":"pong","id":', true],
  // Left out: a comma too many, and one name twice. Apple's reader takes the comma and the first value, and the hub
  // writes neither.
  ['a name without quotes', '{t:"pong","id":1}', true],
  ['something behind it', '{"t":"pong","id":1} x', true],
  ['a number that begins with 0', '{"t":"pong","id":01}', true],
  ['a whole number in another spelling', '{"t":"pong","id":1.0e1}', true],
  ['a control character in a text', '{"t":"po\nng","id":1}', true],
  ['a name that is escaped', '{"t":"\\u0070ong","id":1}', true],
  ['the largest text', longText(hub.MEDIA_TEXT_MAX_CHARS), true],
  ['a text that is too long', longText(hub.MEDIA_TEXT_MAX_CHARS + 1), true],
  // `JSON.parse` takes a number no double holds: it is `Infinity`, or 0.
  ['a number too large for a field nobody reads', '{"t":"pong","id":1,"x":1e400}', true],
  ['such numbers deep in a field nobody reads', '{"t":"pong","id":1,"x":[-1e400,{"y":1e-400}]}', true],
  ['a number too large for a count', '{"t":"pong","id":1e400}', true],
  ['a number too small for a double is 0', '{"t":"pong","id":1e-400}', true],
  ['a number too large for a word', '{"t":"audio","stream":1,"on":false,"reason":1e400}', true],
  ['a number too large that is none', '{"t":"pong","id":1,"x":1e400e}', true],
  ['digits of such a number in a text', '{"t":"pong","id":1,"x":"a\\" 1e400"}', true],
  ['as deep as a text may be nested', nested(TEXT_DEPTH_MAX), true],
  ['one level deeper', nested(TEXT_DEPTH_MAX + 1), true],
  ['one level deeper in objects', `{"t":"pong","id":1,"x":${'{"x":'.repeat(TEXT_DEPTH_MAX - 1)}{}${'}'.repeat(TEXT_DEPTH_MAX - 1)}}`, true],
  ['brackets in a text do not count', `{"t":"pong","id":1,"x":"\\"${'[{'.repeat(TEXT_DEPTH_MAX)}"}`, true],
  ['a text that ends in a backslash hides no bracket', nested(TEXT_DEPTH_MAX + 1, '"a":"\\\\",'), true],
].map(([name, message, isText = false]) => {
  const text = isText ? message : JSON.stringify(message)
  // The depth is the phone's own limit: the hub has none.
  const answer = depthOf(text) > TEXT_DEPTH_MAX ? { ok: false, reason: 'not-json' } : hub.decodeHubMessage(text)
  const sent = { name, ...shortened(text) }
  if (!answer.ok) return { ...sent, refused: answer.reason }
  const used = USED[answer.value.t]
  if (used === undefined) return { ...sent, refused: 'unknown-message' }
  return { ...sent, message: { t: answer.value.t, ...used(answer.value, JSON.parse(text)) } }
})

// ── Text of a phone ──────────────────────────────────────────────────────────

const pageText = [
  { t: 'hello', caps: [] },
  { t: 'ping', id: 7 },
  {
    t: 'open', stream: 1, camera: 42, start: { kind: 'live', intent: 'play' }, profile: 'low',
    accept: { yes: [], no: [] }, audio: true, talk: true, pictures: false,
  },
  { t: 'talk.start', stream: 1, talkSid: 'a "sid"/\\ é' },
  { t: 'talk.stop', stream: 1 },
  { t: 'close', stream: 1 },
  { t: 'bye', reason: 'normal' },
  { t: 'bye', reason: 'protocol-error' },
].map((message) => {
  const text = hub.encodeMediaText(message)
  const answer = hub.decodePageMessage(text)
  // `pictures` is ahead of the hub: it must at least not be in the way of one that does not know it.
  if (!answer.ok) throw new Error(`the hub does not take ${text}: ${answer.reason} ${answer.field ?? ''}`)
  return JSON.parse(text)
})

// ── Which carrier an address gets ────────────────────────────────────────────

/** A rule of the phone, not of the hub: both platforms read this one list. */
const routes = [
  ['https://hub.example', 'socket'],
  ['HTTPS://hub.example:4443/base/', 'socket'],
  ['https://my_hub.local:4443', 'socket'],
  ['https://my_hub', 'socket'],
  ['http://192.0.2.7:4443', 'channel'],
  ['http://my_hub:4443/base', 'channel'],
  ['ws://hub.example', null],
  ['wss://hub.example', null],
  ['ftp://hub.example', null],
  ['hub.example', null],
  ['https://', null],
  ['https://:4443', null],
  ['https://a:b@hub.example', null],
  ['https://a:b@my_hub', null],
  ['https://a@my_hub', null],
  ['https://my_hub:port', null],
  ['https://a b', null],
].map(([address, route]) => ({ address, route }))

// ── Mu-law ───────────────────────────────────────────────────────────────────

const samples = [
  0, 1, -1, 3, 4, -4, 7, 8, 100, -100, 131, 132, 1000, -1000, 8031, 8159, 12_345, -12_345, 32_635, 32_636, 32_767, -32_767, -32_768,
  ...Array.from({ length: 200 }, (_, at) => Math.round(30_000 * Math.sin(at * 0.37) * (at / 200))),
]
const muLaw = {
  samples, encoded: hex(samples.map((sample) => hub.toMuLaw(sample / 32_767))),
  /** The sample of each of the 256 bytes. */
  decoded: (() => {
    const pcm = hub.decodeUlawToS16le(Buffer.from(Array.from({ length: 256 }, (_, byte) => byte)))
    return Array.from({ length: 256 }, (_, at) => pcm.readInt16LE(at * 2))
  })(),
}

const limits = {
  subprotocol: hub.MEDIA_SUBPROTOCOL,
  route: `/addon/${hub.MEDIA_SOCKET_ROUTE.addonId}/${hub.MEDIA_SOCKET_ROUTE.prefix}`,
  headerBytes: hub.MEDIA_HEADER_BYTES,
  messageMaxBytes: hub.MEDIA_PIECE_MAX_BYTES,
  textMaxChars: hub.MEDIA_TEXT_MAX_CHARS,
  offerMaxChars: hub.MEDIA_CHANNEL_OFFER_MAX_CHARS,
  channelOpenMaxMs: hub.MEDIA_CHANNEL_OPEN_MAX_MS,
  voiceFrameBytes: hub.VOICE_FRAME_MAX_BYTES,
  voiceLateMaxMs: hub.VOICE_LATE_MAX_MS,
  closeCodes: hub.MEDIA_CLOSE_CODES,
}

/** The words a message may carry. Any other becomes `other`. */
const wordsOf = (name, field) => {
  const message = hub.HubMessageSchema.options.find((option) => option.shape.t.values.has(name))
  const schema = message.shape[field]
  const [known] = (schema.def.type === 'nullable' ? schema.unwrap() : schema).options
  return [...known.options].sort()
}
const words = {
  bye: wordsOf('bye', 'reason'),
  refusal: wordsOf('refused', 'reason'),
  state: wordsOf('state', 'state'),
  ended: wordsOf('ended', 'reason'),
  silence: wordsOf('audio', 'reason'),
  talkEnd: wordsOf('talk.ended', 'reason'),
}

const text = `${JSON.stringify({ limits, words, voice, read, audioConfig, hubText, pageText, routes, muLaw }, null, 1)
  // A list of numbers on one line.
  .replace(/\[[\s\d,-]+\]/g, (list) => list.replace(/\s+/g, ''))}\n`
if (args.check) {
  if (readFileSync(FILE, 'utf8') !== text) {
    console.error('vectors/protocol.json is not what the code of this hub says: generate it again')
    process.exit(1)
  }
  console.log('the vectors are up to date')
} else {
  writeFileSync(FILE, text)
  console.log(`${voice.length + read.length + audioConfig.length + hubText.length + pageText.length + routes.length} vectors, ${text.length} characters`)
}
