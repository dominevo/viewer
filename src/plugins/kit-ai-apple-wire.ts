/**
 * kit-ai-apple-wire — everything the Apple AI module answers, read field by field (planning#1520).
 *
 * The native side is a binary of another build: nothing it says is trusted. A status that is not exactly one of
 * the module's shapes is `null` (the engine then answers `unknown`, never "unavailable"), and an outcome that is
 * not exactly a result or one of the module's failure codes is `error`. A failure crosses the bridge as ONE code
 * word; no text of a prompt, an answer or a framework error is read here, so none can reach the app or a log.
 */
import type { AiDeviceEngineStatus, AiEngineLanguage, AiEngineOutcome } from './kit-ai-engine.js'
import type { AiCapabilities, AiFailure, AiLimits, AiTextResult, AiTranslateResult, AiValueResult } from './kit-ai-types.js'

/** The answer shape this adapter was written for (`protocolVersion` of the module). A module with another number is not used. */
export const APPLE_AI_PROTOCOL = 2

/**
 * The translation engine has no context window. These bound one request of the shell, so one run stays short and
 * can be stopped: the most texts of a batch, and the characters of all of them together.
 */
export const APPLE_TRANSLATOR_LIMITS: AiLimits = { contextTokens: null, maxInputChars: 8000, maxOutputChars: 16000, maxBatch: 32 }

// `images: null`: photos in a conversation need the iOS 27 SDK (planning#1286); this module is built with 26.
const MODEL_CAPABILITIES: AiCapabilities = { structured: 'constrained', incremental: true, offline: true, images: null }
const TRANSLATOR_CAPABILITIES: AiCapabilities = { structured: 'validated', incremental: false, offline: true, images: null }

const ERROR: AiFailure = { status: 'error' }

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? Reflect.get(value, key) : undefined
}

const isPositiveInt = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0
const isTag = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 64

/** The states both statuses share. `undefined`: not one of them. */
function sharedState(state: unknown): AiDeviceEngineStatus | undefined {
  if (state === 'not-eligible') return { state: 'unavailable', reason: 'device-not-eligible' }
  if (state === 'setting-off') return { state: 'unavailable', reason: 'system-setting-off' }
  if (state === 'unsupported-os') return { state: 'unavailable', reason: 'not-supported' }
  if (state === 'preparing') return { state: 'preparing' }
  if (state === 'unknown') return { state: 'unknown' }
  return undefined
}

/** The model's status, or `null` when the answer is not one. */
export function parseAppleModelStatus(wire: unknown): AiDeviceEngineStatus | null {
  const state = field(wire, 'state')
  if (state !== 'available') return sharedState(state) ?? null
  const contextTokens = field(wire, 'contextTokens')
  const maxInputChars = field(wire, 'maxInputChars')
  const maxOutputChars = field(wire, 'maxOutputChars')
  const tags = field(wire, 'languages')
  if (!isPositiveInt(contextTokens) || !isPositiveInt(maxInputChars) || !isPositiveInt(maxOutputChars)) return null
  if (!Array.isArray(tags) || !tags.every(isTag)) return null
  const languages: readonly AiEngineLanguage[] = tags.map((tag) => ({ tag, state: 'ready' }))
  return {
    state: 'ready',
    reach: 'device',
    // The model does not translate batches: one text is the only batch it would ever be asked.
    limits: { contextTokens, maxInputChars, maxOutputChars, maxBatch: 1 },
    capabilities: MODEL_CAPABILITIES,
    languages,
    oneRunAtATime: true,
  }
}

function parseTranslatorLanguage(wire: unknown): AiEngineLanguage | null {
  const tag = field(wire, 'tag')
  const state = field(wire, 'state')
  if (!isTag(tag) || (state !== 'ready' && state !== 'missing')) return null
  return { tag, state }
}

/** The translation engine's status, or `null` when the answer is not one. */
export function parseAppleTranslatorStatus(wire: unknown): AiDeviceEngineStatus | null {
  const state = field(wire, 'state')
  if (state !== 'available') return sharedState(state) ?? null
  const list = field(wire, 'languages')
  if (!Array.isArray(list)) return null
  const languages: AiEngineLanguage[] = []
  for (const item of list) {
    const language = parseTranslatorLanguage(item)
    // One unreadable entry makes the whole list a guess: a language left out would read as "not supported".
    if (language === null) return null
    languages.push(language)
  }
  return {
    state: 'ready',
    reach: 'device',
    limits: APPLE_TRANSLATOR_LIMITS,
    capabilities: TRANSLATOR_CAPABILITIES,
    languages,
    oneRunAtATime: true,
  }
}

/**
 * The module's failure codes that say the ENGINE may no longer be what its last status said: read it again.
 * `language-missing` is one: the status lists languages, the system holds PAIRS, and a pair that turned out not to
 * be on the device may mean a language was removed.
 */
const STATUS_CODES: ReadonlySet<string> = new Set(['assets-unavailable', 'device-not-eligible', 'setting-off', 'preparing', 'not-supported', 'language-missing'])

/**
 * The module's codes the contract has no word for: the app is told `error`, and without these a reader of the
 * logs could not tell a schema the system refused from a model still downloading. A closed list: a code outside
 * it is never repeated, because a module could put anything in that field.
 */
const NATIVE_REASONS = ['schema-refused', 'preparing', 'assets-unavailable', 'bad-request'] as const
export type AppleNativeReason = (typeof NATIVE_REASONS)[number]
const nativeReasonOf = (code: string): AppleNativeReason | null => NATIVE_REASONS.find((reason) => reason === code) ?? null

export interface AppleFailure {
  readonly failure: AiFailure
  /** The status should be read again from the system. The failure itself never becomes the status. */
  readonly rereadStatus: boolean
  /** For the log only, and only behind a bare `error`: why the module failed the run. */
  readonly nativeReason: AppleNativeReason | null
}

/**
 * A failure of the module as a contract outcome. `limits`: the limits of the engine's last ready status, for
 * `too-long`; without them the run is `error`, never a `too-long` with invented numbers.
 */
export function parseAppleFailure(wire: unknown, limits: AiLimits | null): AppleFailure {
  const code = field(wire, 'status') === 'failed' ? field(wire, 'code') : undefined
  if (typeof code !== 'string') return { failure: ERROR, rereadStatus: false, nativeReason: null }
  const failure = failureOf(code, limits)
  return { failure, rereadStatus: STATUS_CODES.has(code), nativeReason: failure.status === 'error' ? nativeReasonOf(code) : null }
}

function failureOf(code: string, limits: AiLimits | null): AiFailure {
  switch (code) {
    case 'cancelled':
      return { status: 'cancelled' }
    case 'busy':
      return { status: 'busy' }
    case 'invalid-output':
      return { status: 'invalid-output' }
    case 'refused-guardrail':
      return { status: 'refused', by: 'guardrail' }
    case 'refused-model':
      return { status: 'refused', by: 'model' }
    case 'too-long':
      return limits === null ? ERROR : { status: 'too-long', limits }
    case 'limit-reached':
      return { status: 'limit-reached', retryAfterMs: null }
    case 'language-not-supported':
      return { status: 'unavailable', reason: 'language-not-supported' }
    case 'language-missing':
      return { status: 'unavailable', reason: 'language-missing' }
    case 'not-supported':
      return { status: 'unavailable', reason: 'not-supported' }
    case 'device-not-eligible':
      return { status: 'unavailable', reason: 'device-not-eligible' }
    case 'setting-off':
      return { status: 'unavailable', reason: 'system-setting-off' }
    // `preparing`, `assets-unavailable`, `schema-refused`, `bad-request`, `error` and any word of a newer module.
    default:
      return ERROR
  }
}

/**
 * Cut to `max` UTF-16 units without leaving half of a surrogate pair at the end.
 *
 * The unit of every character count of these engines is the UTF-16 code unit, a string's `length`: the cap a run
 * sends (`maxOutputChars`), the limits of a status, and the cut the native side makes (`AppleAiText.cut`, which
 * also keeps a whole character such as a joined emoji). This is the second cut, for a native side that did none.
 */
export function cutAppleText(text: string, max: number): string {
  if (text.length <= max) return text
  const last = text.charCodeAt(max - 1)
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max)
}

export type AppleParsed<T> = { readonly done: AiEngineOutcome<T> } | { readonly failed: unknown }

const isDone = (wire: unknown): boolean => field(wire, 'status') === 'done'

/** A text answer. The native side already cut it; it is cut again here, because that side is not trusted. */
export function parseAppleText(wire: unknown, maxOutputChars: number): AppleParsed<AiTextResult> {
  if (!isDone(wire)) return { failed: wire }
  const text = field(wire, 'text')
  const truncated = field(wire, 'truncated')
  if (typeof text !== 'string' || typeof truncated !== 'boolean') return { done: ERROR }
  const kept = cutAppleText(text, maxOutputChars)
  return { done: { status: 'done', value: { text: kept, truncated: truncated || kept.length < text.length } } }
}

/** A structured answer: JSON text the system generated under the schema. Not JSON, or over the limit: invalid. */
export function parseAppleValue(wire: unknown, maxOutputChars: number): AppleParsed<AiValueResult> {
  if (!isDone(wire)) return { failed: wire }
  const json = field(wire, 'json')
  if (typeof json !== 'string') return { done: ERROR }
  if (json.length > maxOutputChars) return { done: { status: 'invalid-output' } }
  try {
    const value: unknown = JSON.parse(json)
    return { done: { status: 'done', value: { value } } }
  } catch {
    return { done: { status: 'invalid-output' } }
  }
}

/** A batch of translations: exactly one text per text asked, or nothing. */
export function parseAppleTranslations(wire: unknown, asked: number): AppleParsed<AiTranslateResult> {
  if (!isDone(wire)) return { failed: wire }
  const texts = field(wire, 'texts')
  if (!Array.isArray(texts) || texts.length !== asked) return { done: ERROR }
  const kept: string[] = []
  for (const text of texts) {
    if (typeof text !== 'string') return { done: ERROR }
    kept.push(text)
  }
  return { done: { status: 'done', value: { texts: kept, engine: 'translator' } } }
}

/** A text-so-far event of one run, or `null`. */
export interface AppleRunText {
  readonly runId: string
  readonly text: string
}
export function parseAppleRunText(body: unknown): AppleRunText | null {
  const runId = field(body, 'runId')
  const text = field(body, 'text')
  return typeof runId === 'string' && typeof text === 'string' ? { runId, text } : null
}
