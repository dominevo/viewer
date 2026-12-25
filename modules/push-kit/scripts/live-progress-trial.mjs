#!/usr/bin/env node
/**
 * Test sender of the Live Activity trial (planning#1596): it plays the hub. It seals an invented document for ONE phone and
 * asks the relay to send it.
 *
 *   node live-progress-trial.mjs <private.json> <start|update|end> [options]
 *
 * <private.json> must be readable by its owner only (chmod 600) and holds:
 *   { "relayBaseUrl", "credential", "publicKeyJwk", "keyFingerprint" }
 * No credential is taken from the command line or the environment, and none is ever printed. The id of the running activity
 * is kept beside that file, in `<private>.state.json`; an id is not a secret.
 *
 * Options: --kind time|elapsed|fraction|list  --title <text>  --started <minutes ago>  --ends <minutes from now>
 *          --fraction <0..1>  --stale <minutes from now>  --priority 5|10  --poster artifact:<id>  --hide-names
 *          --keep <minutes the finished card stays>  --design <key> (reserved: today's app ignores it)  --dry-run (print sizes, send nothing)
 */
import { Buffer } from 'node:buffer'
import { constants, createCipheriv, createHash, createPublicKey, publicEncrypt, randomBytes } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

export const ATTRIBUTES_TYPE = 'DominevoLiveAttributes'
/** ActivityKit's limit for a whole payload. */
export const MAX_PAYLOAD_BYTES = 4096
export const KINDS = ['time', 'elapsed', 'fraction', 'list']
const MINUTE = 60_000
/** As the relay makes one; a line break or a space in it would end up in an error text of `fetch`. */
const CREDENTIAL = /^rdc_[A-Za-z0-9_-]+$/
const USAGE = 'usage: live-progress-trial.mjs <private.json> <start|update|end> [options, see the top of the file]'

/** An error whose text is written here, word for word: the only kind that is printed. */
class TrialError extends Error {}

/** What may reach the terminal. A library's own message can quote the credential (JSON.parse and fetch both do). */
export function failureText(error) {
  return error instanceof TrialError ? error.message : 'the command failed for an unexpected reason'
}

/** Runs `step`; whatever it throws becomes `text`. The cause is dropped on purpose. */
function saying(text, step) {
  try {
    return step()
  } catch {
    throw new TrialError(text)
  }
}

/** The hub's envelope: `base64(JSON{k,i,p,t})`, AES-256-GCM under a key wrapped with RSA-OAEP (SHA-256). */
export function sealFor(publicKeyJwk, value) {
  const key = createPublicKey({ key: JSON.parse(publicKeyJwk), format: 'jwk' })
  const aes = randomBytes(32)
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', aes, nonce)
  const sealed = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  const wrapped = publicEncrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, aes)
  const wire = {
    k: wrapped.toString('base64'),
    i: nonce.toString('base64'),
    p: sealed.toString('base64'),
    t: cipher.getAuthTag().toString('base64'),
  }
  return Buffer.from(JSON.stringify(wire)).toString('base64')
}

/** The name of an activity, as the relay and the phone derive it. */
export function activityIdOf(sealedAttributes) {
  return createHash('sha256').update(sealedAttributes).digest('base64url')
}

function rows(options, now) {
  const startedAt = now - options.started * MINUTE
  const picture = options.poster === undefined ? {} : { image: options.poster }
  const base = { tone: 'primary', state: 'running', startedAt }
  const endsAt = now + options.ends * MINUTE
  const time = { ...base, id: 't1', title: options.title ?? 'Washing machine', subtitle: 'Cotton 40', icon: 'washing-machine', endsAt, endsAtSource: 'device', ...picture }
  const elapsed = { ...base, id: 't2', title: options.title ?? 'Dryer', icon: 'wind', note: 'It does not say when it ends.' }
  const fraction = { ...base, id: 't3', title: options.title ?? 'Mower', subtitle: 'Mowing', icon: 'tractor', fraction: options.fraction }
  switch (options.kind) {
    case 'elapsed':
      return [{ ...elapsed, ...picture }]
    case 'fraction':
      return [{ ...fraction, ...picture }]
    case 'list':
      return [time, fraction, elapsed]
    default:
      return [time]
  }
}

export function documentOf(event, options, now) {
  const items = rows(options, now)
  return {
    v: 1,
    group: 'devices',
    at: now,
    more: 0,
    ...(options.hideNames ? { hideNames: true } : {}),
    ...(options.design === undefined ? {} : { design: { v: 1, key: options.design } }),
    items: event === 'end' ? items.map((item) => ({ ...item, state: 'done', endsAt: now, note: '0.8 kWh' })) : items,
  }
}

/** The relay request of one event. An alert is mandatory on a start and stays neutral: Apple reads it. */
export function buildPush(event, config, options, now, activityId) {
  const content = (value) => ({ v: 1, f: config.keyFingerprint, e: sealFor(config.publicKeyJwk, value) })
  const seconds = (at) => Math.floor(at / 1000)
  const aps = {
    timestamp: seconds(now),
    event,
    'content-state': content(documentOf(event, options, now)),
    ...(event === 'end'
      ? { 'dismissal-date': seconds(now + options.keep * MINUTE) }
      : { 'stale-date': seconds(now + options.stale * MINUTE) }),
    ...(event === 'start'
      ? {
          'attributes-type': ATTRIBUTES_TYPE,
          attributes: content({ v: 1, group: 'devices' }),
          'input-push-token': 1,
          alert: { title: 'Something is running at home' },
        }
      : {}),
  }
  return {
    payload: { aps },
    pushType: 'liveactivity',
    priority: options.priority,
    ...(event === 'start' ? {} : { activityId }),
  }
}

export function payloadBytes(push) {
  return Buffer.byteLength(JSON.stringify(push.payload))
}

export function readConfig(path) {
  const mode = saying('the private file cannot be read', () => statSync(path).mode & 0o777)
  if ((mode & 0o077) !== 0) throw new TrialError(`the private file is readable by others (${mode.toString(8)}): run chmod 600 on it`)
  const text = saying('the private file cannot be read', () => readFileSync(path, 'utf8'))
  const raw = saying('the private file is not valid JSON', () => JSON.parse(text))
  if (typeof raw !== 'object' || raw === null) throw new TrialError('the private file is not a JSON object')
  for (const key of ['relayBaseUrl', 'credential', 'publicKeyJwk', 'keyFingerprint']) {
    if (typeof raw[key] !== 'string' && !(key === 'publicKeyJwk' && typeof raw[key] === 'object')) throw new TrialError(`the private file has no ${key}`)
  }
  if (!CREDENTIAL.test(raw.credential)) throw new TrialError('the credential in the private file has not the form rdc_... (one line, no spaces)')
  if (!raw.relayBaseUrl.startsWith('https://') || !URL.canParse(raw.relayBaseUrl)) throw new TrialError('relayBaseUrl must be an https address')
  // Pasted from the log it may be an object instead of text.
  const publicKeyJwk = typeof raw.publicKeyJwk === 'string' ? raw.publicKeyJwk : JSON.stringify(raw.publicKeyJwk)
  saying('the publicKeyJwk in the private file is not a public key', () => createPublicKey({ key: JSON.parse(publicKeyJwk), format: 'jwk' }))
  return { ...raw, publicKeyJwk }
}

function number(value, fallback, name) {
  if (value === undefined) return fallback
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) throw new TrialError(`--${name} is not a number`)
  return parsed
}

export function readOptions(argv) {
  const { values, positionals } = saying(USAGE, () => parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      kind: { type: 'string' }, title: { type: 'string' }, started: { type: 'string' }, ends: { type: 'string' },
      fraction: { type: 'string' }, stale: { type: 'string' }, priority: { type: 'string' }, poster: { type: 'string' },
      keep: { type: 'string' }, design: { type: 'string' }, 'hide-names': { type: 'boolean' }, 'dry-run': { type: 'boolean' },
    },
  }))
  const [path, event] = positionals
  if (path === undefined || !['start', 'update', 'end'].includes(event)) {
    throw new TrialError(USAGE)
  }
  const kind = values.kind ?? 'time'
  if (!KINDS.includes(kind)) throw new TrialError(`--kind is one of ${KINDS.join(', ')}`)
  const priority = number(values.priority, event === 'update' ? 5 : 10, 'priority')
  if (priority !== 5 && priority !== 10) throw new TrialError('--priority is 5 or 10')
  const ends = number(values.ends, 42, 'ends')
  return {
    path,
    event,
    options: {
      kind, priority, ends,
      title: values.title,
      design: values.design,
      started: number(values.started, 5, 'started'),
      fraction: number(values.fraction, 0.4, 'fraction'),
      stale: number(values.stale, ends + 2, 'stale'),
      keep: number(values.keep, 30, 'keep'),
      poster: values.poster,
      hideNames: values['hide-names'] === true,
      dryRun: values['dry-run'] === true,
    },
  }
}

function readState(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    // no activity was started from this file yet
    return {}
  }
}

/** Sends one event and answers what may be printed: never a token, a credential or the sealed text. */
export async function run(argv, { fetch: send = fetch, now = Date.now() } = {}) {
  const { path, event, options } = readOptions(argv)
  const config = readConfig(path)
  const stateFile = `${path}.state.json`
  const { activityId } = readState(stateFile)
  if (event !== 'start' && activityId === undefined) throw new TrialError('no activity was started from this file: run start first')
  const push = buildPush(event, config, options, now, activityId)
  const bytes = payloadBytes(push)
  if (bytes > MAX_PAYLOAD_BYTES) throw new TrialError(`the payload is ${bytes} bytes, more than ${MAX_PAYLOAD_BYTES}`)
  if (options.dryRun) return { event, bytes, sent: false }
  const response = await send(`${config.relayBaseUrl.replace(/\/+$/, '')}/api/v1/relay/push`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.credential}` },
    body: JSON.stringify(push),
  }).catch(() => {
    throw new TrialError('the relay could not be reached')
  })
  const body = await response.json().catch(() => ({}))
  const ok = response.status >= 200 && response.status < 300
  if (ok && event === 'start') {
    if (typeof body.activityId !== 'string') throw new TrialError('the relay named no activity: is it the version with Live Activities?')
    writeFileSync(stateFile, JSON.stringify({ activityId: body.activityId, startedAt: now }))
  }
  return {
    event,
    bytes,
    sent: ok,
    http: response.status,
    // Named answers only: activity-pending (the phone's token is not there yet), no-activity, rate-limited, gone ...
    status: typeof body.status === 'string' ? body.status : undefined,
    activity: (body.activityId ?? activityId)?.slice(0, 8),
    // What the app writes for the same moment in its diagnostic log.
    at: new Date(now).toISOString(),
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const answer = await run(process.argv.slice(2))
    process.stdout.write(`${JSON.stringify(answer)}\n`)
    if (answer.sent !== true && answer.http !== undefined) process.exitCode = 1
  } catch (error) {
    process.stderr.write(`${failureText(error)}\n`)
    process.exitCode = 1
  }
}
