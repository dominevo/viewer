/**
 * Writes `vectors/words.json`, which the Swift tests of this module read. No message is written down here by hand:
 * every one is made from the hub's own schema (each kind, each field at its smallest and largest, each word of a list,
 * with and without what may be absent), and then read by the hub's own reader.
 *
 * - `hubText`: what a hub may say, and what a picture must read in it. A kind a picture does not read has `word: null`.
 * - `pageText`: what a picture may say, as the hub's schema allows it. The Swift side must write exactly these.
 *
 *   node modules/live-picture/scripts/generate-vectors.mjs --hub <checkout of the server> [--check]
 *   node modules/live-picture/scripts/generate-vectors.mjs --hub <checkout> --said <file>
 *
 * `--check` writes nothing, and fails when the file is not what the hub's code says now. `--said` reads the texts a
 * Swift run wrote (one a line, `check-swift.mjs` makes the file) and fails when the hub's reader refuses one of them.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { hubDir, importFromHub } from '../../live-call/scripts/hub-source.mjs'

const { values: args } = parseArgs({
  options: { hub: { type: 'string' }, check: { type: 'boolean', default: false }, said: { type: 'string' } },
})
const FILE = fileURLToPath(new URL('../vectors/words.json', import.meta.url))

const hub = await importFromHub(hubDir(args.hub), `
  export * from './packages/types/src/media-protocol/index.ts'
  export { HubMessageSchema, MEDIA_FEATURES } from './packages/types/src/media-protocol/hub-messages.ts'
  export { PageMessageSchema } from './packages/types/src/media-protocol/page-messages.ts'
  export { CODEC_STRING } from './packages/types/src/media-protocol/payloads.ts'
  export { CamProfileSchema } from './packages/types/src/capabilities/schemas/streaming-shared.ts'
`)

if (args.said !== undefined) {
  const texts = readFileSync(args.said, 'utf8').split('\n').filter((line) => line !== '')
  const refused = texts.map((text) => ({ text, answer: hub.decodePageMessage(text) })).filter(({ answer }) => !answer.ok)
  for (const { text, answer } of refused) console.error(`the hub does not take ${text}: ${answer.reason} ${answer.field ?? ''}`)
  const kinds = new Set(texts.map((text) => JSON.parse(text).t))
  console.log(`${texts.length} texts of ${kinds.size} kinds read by the hub's schema, ${refused.length} refused`)
  process.exit(refused.length === 0 && texts.length > 0 ? 0 : 1)
}

// ── Samples out of a schema ──────────────────────────────────────────────────

const ABSENT = Symbol('absent')
/** The most samples of one object: enough for every word of the longest list. */
const SAMPLES_MAX = 24
/** A text with a pattern cannot be made from the pattern: these are tried, and the hub's reader has the last word. */
const TEXTS = new Map([
  [hub.CODEC_STRING.source, ['avc1.640028', 'hvc1.1.6.L93.B0', '!'.repeat(64), '~']],
  // Of a start in a clip, which a picture never asks for.
  [String.raw`^\P{C}+$`, ['clip']],
  ['^[A-Za-z0-9@/._-]+$', ['provider']],
])
/**
 * Where the schema takes any text and keeps what it knows, the words it knows are in a transform, which cannot be
 * read. They are named here by the hub's own lists, with one word no list has.
 */
const WORDS = new Map([
  ['welcome.features', [...hub.MEDIA_FEATURES, 'a-later-word']],
  ['opened.profiles', [...hub.CamProfileSchema.options, 'a-later-word']],
])

const lengthOf = (low, high, elements) => [low, high].map((length) => Array.from({ length }, (_, at) => elements[at % elements.length]))

function variants(schema, path) {
  const { def, bag = {} } = schema._zod
  switch (def.type) {
    case 'literal': return [...def.values]
    case 'boolean': return [false, true]
    case 'enum': return Object.values(def.entries)
    case 'nullable': return [...variants(def.innerType, path), null]
    case 'optional': return [ABSENT, ...variants(def.innerType, path)]
    case 'catch':
    case 'readonly': return variants(def.innerType, path)
    case 'pipe': return variants(def.in, path)
    case 'union': return def.options.flatMap((option) => variants(option, path))
    case 'object': return samples(schema, path)
    case 'number': {
      const isWhole = bag.format === 'safeint'
      const step = isWhole ? 1 : 0.5
      const low = Math.max(bag.minimum ?? -1.5, bag.exclusiveMinimum === undefined ? -Infinity : bag.exclusiveMinimum + step)
      const high = Math.min(bag.maximum ?? 1_500_000.5, bag.exclusiveMaximum === undefined ? Infinity : bag.exclusiveMaximum - step)
      return [low, high]
    }
    case 'string': {
      const patterns = [...(bag.patterns ?? [])]
      if (patterns.length > 0) {
        const known = patterns.map((pattern) => TEXTS.get(pattern.source))
        if (patterns.length > 1 || known[0] === undefined) throw new Error(`${path}: no text is known for the pattern ${patterns[0].source}`)
        return known[0].filter((text) => text.length >= (bag.minimum ?? 0) && text.length <= (bag.maximum ?? Infinity))
      }
      return [...new Set(['x'.repeat(bag.minimum ?? 0), 'x'.repeat(bag.maximum ?? 8)])]
    }
    case 'array': {
      const elements = WORDS.get(path) ?? variants(def.element, path)
      const most = bag.maximum ?? Math.max(elements.length, bag.minimum ?? 0)
      return lengthOf(bag.minimum ?? 0, most, elements)
    }
    default: throw new Error(`${path}: a schema of type ${def.type} is not known to this generator`)
  }
}

/** The first has nothing that may be absent and every field at its first value; the next ones go through the rest. */
function samples(schema, path) {
  const fields = Object.entries(schema._zod.def.shape).map(([name, field]) => [name, variants(field, path === '' ? name : `${path}.${name}`)])
  const count = Math.min(SAMPLES_MAX, Math.max(...fields.map(([, values]) => values.length)))
  const made = Array.from({ length: count }, (_, at) =>
    Object.fromEntries(fields.map(([name, values]) => [name, values[at % values.length]]).filter(([, value]) => value !== ABSENT)))
  return made.filter((sample, at) => made.findIndex((other) => isDeepStrictEqual(other, sample)) === at)
}

/** Of each kind of a union of messages: its name and its samples. A kind's own fields are found under its name. */
const kinds = (schema) =>
  schema._zod.def.options.map((option) => {
    const [t] = option._zod.def.shape.t._zod.def.values
    return { t, samples: samples(option, t) }
  })

// ── What a hub says, and what a picture reads in it ──────────────────────────

const orNull = (value) => value ?? null
const servedOf = (parsed, sent) => ({
  // A word of a later hub is handed on as it is; a quality of the camera this reader does not know is left out.
  served: sent.served, codecPath: sent.codecPath, reduced: sent.reduced, profiles: parsed.profiles ?? [],
  autoStep: parsed.auto === undefined ? null : sent.auto.step,
})
const unaskedOf = (parsed, sent) => (parsed.auto !== undefined && sent.auto.why === 'codec-unasked' ? orNull(parsed.auto.codec) : null)
/** Of each kind a picture reads, the fields it uses. Every other kind is named in `UNREAD`. */
const READ = {
  welcome: () => ({ word: 'welcome' }),
  bye: (parsed, sent) => ({ word: 'bye', reason: sent.reason }),
  opened: (parsed, sent) => ({ word: 'opened', stream: sent.stream, served: servedOf(parsed, sent), hasSound: sent.audio, unaskedCodec: unaskedOf(parsed, sent) }),
  profile: (parsed, sent) => ({ word: 'profile', stream: sent.stream, served: servedOf(parsed, sent), unaskedCodec: unaskedOf(parsed, sent) }),
  refused: (parsed, sent) => ({ word: 'refused', stream: sent.stream, command: sent.command, reason: sent.reason, codec: orNull(parsed.codec) }),
  state: (parsed, sent) => ({ word: 'state', stream: sent.stream, state: sent.state }),
  // A live picture runs forwards: a run that goes backwards is of a recording, and not read.
  run: (parsed) => (parsed.rate > 0 ? { word: 'run', stream: parsed.stream, run: parsed.run, atMs: parsed.atMs, rate: parsed.rate, ptsBase: parsed.ptsBase } : null),
  drop: (parsed) => ({ word: 'drop', stream: parsed.stream, pictures: parsed.pictures }),
  ended: (parsed, sent) => ({ word: 'ended', stream: sent.stream, reason: sent.reason, fallback: sent.fallback }),
  audio: (parsed, sent) => ({ word: 'audio', stream: sent.stream, isOn: sent.on, reason: sent.reason }),
}
const UNREAD = ['pong', 'attach', 'gap', 'clipInfo', 'talk.started', 'talk.refused', 'talk.ack', 'talk.ended']

const hubKinds = kinds(hub.HubMessageSchema)
const undecided = hubKinds.map(({ t }) => t).filter((t) => READ[t] === undefined && !UNREAD.includes(t))
if (undecided.length > 0) throw new Error(`the hub says ${undecided.join(', ')}: decide here whether a picture reads it`)
const hubText = hubKinds.flatMap(({ t, samples: made }) =>
  made.map((sent) => {
    const text = JSON.stringify(sent)
    const answer = hub.decodeHubMessage(text)
    if (!answer.ok) throw new Error(`the hub's own reader refuses a sample of its schema: ${text}: ${answer.reason} ${answer.field ?? ''}`)
    return { text, word: READ[t]?.(answer.value, sent) ?? null }
  }))

// ── What a picture says ──────────────────────────────────────────────────────

/** Of each kind a picture says: which of the schema's samples it can say. A call's own kinds are in `UNSAID`. */
const SAID = {
  // A picture names no ability of its own.
  hello: (sample) => ({ ...sample, caps: [] }),
  // Only a word the hub knows: another one would reach it as `other`.
  bye: (sample) => (hub.MediaByeReasonSchema.parse(sample.reason) === sample.reason ? sample : null),
  // Live pictures, with no talk and no size of the view.
  open: ({ view, ...sample }) => (sample.start.kind === 'live' ? { ...sample, talk: false, pictures: true } : null),
  close: (sample) => sample,
  ack: (sample) => sample,
  setProfile: (sample) => sample,
  accept: (sample) => sample,
  setAudio: (sample) => sample,
  keyframe: (sample) => sample,
}
const UNSAID = [
  'ping', 'talk.start', 'talk.stop', 'warm', 'scrubStart', 'scrubTo', 'scrubCommit', 'seek', 'setRate', 'pause', 'resume', 'step', 'goLive',
]
const pageKinds = kinds(hub.PageMessageSchema)
const unplaced = pageKinds.map(({ t }) => t).filter((t) => SAID[t] === undefined && !UNSAID.includes(t))
if (unplaced.length > 0) throw new Error(`a page may say ${unplaced.join(', ')}: decide here whether a picture says it`)
const pageText = pageKinds
  .filter(({ t }) => SAID[t] !== undefined)
  .flatMap(({ t, samples: made }) => made.map((sample) => SAID[t](sample)).filter((sample) => sample !== null))
  .filter((sample, at, all) => all.findIndex((other) => isDeepStrictEqual(other, sample)) === at)
for (const sample of pageText) {
  const text = JSON.stringify(sample)
  const answer = hub.decodePageMessage(text)
  if (!answer.ok) throw new Error(`the hub does not take ${text}: ${answer.reason} ${answer.field ?? ''}`)
  // A field the schema does not know would be dropped without a word.
  if (!isDeepStrictEqual(answer.value, sample)) throw new Error(`the hub reads ${text} as ${JSON.stringify(answer.value)}`)
}

const vectors = {
  hubKinds: { read: Object.keys(READ), unread: UNREAD },
  pageKinds: { said: Object.keys(SAID), unsaid: UNSAID },
  hubText,
  pageText,
}
const written = `${JSON.stringify(vectors, null, 1)}\n`
if (args.check) {
  if (readFileSync(FILE, 'utf8') !== written) {
    console.error('vectors/words.json is not what the hub says now: run this script without --check')
    process.exit(1)
  }
  console.log(`vectors/words.json is what the hub says: ${hubText.length} texts of a hub, ${pageText.length} of a picture`)
} else {
  writeFileSync(FILE, written)
  console.log(`${FILE}: ${hubText.length} texts of a hub, ${pageText.length} of a picture`)
}
