/**
 * kit-ai-parse — nothing an engine or an app hands the runner is trusted (planning#1520).
 *
 * An engine is native code, a browser API or a hub of another version; an app is a bundle the shell did not build.
 * Their values are read here field by field:
 * - a failure is REBUILT from fields that are one of the contract's words. Anything else is `error`. No free text
 *   of an engine (a message, a stack, a reason it made up) reaches the app or the log, because it may quote the
 *   prompt;
 * - a result is taken only when it has the shape of its verb;
 * - a status that is not well formed is a failed engine (`kit-ai-engine.ts`);
 * - an input that is not what the verb takes ends the run as `error` before any engine is called.
 */
import type {
  AiChatInput,
  AiChatTurn,
  AiFailure,
  AiGenerateInput,
  AiHomeLeftOut,
  AiLimitReached,
  AiLimits,
  AiPersonLimit,
  AiPlainFailureStatus,
  AiReach,
  AiTextResult,
  AiTranslateInput,
  AiTranslateResult,
  AiUnavailableReason,
  AiValueResult,
} from './kit-ai-types.js'

type Words<T extends string> = Readonly<Record<T, true>>

/** A guard for one of the contract's closed word lists. A word added to the type must be added to its table. */
export function oneOf<T extends string>(words: Words<T>): (value: unknown) => value is T {
  return (value): value is T => typeof value === 'string' && Object.hasOwn(words, value)
}

export const isAiReach = oneOf<AiReach>({ device: true, 'hub-local': true, 'hub-cloud': true })

export const isAiUnavailableReason = oneOf<AiUnavailableReason>({
  'not-supported': true,
  'device-not-eligible': true,
  'system-setting-off': true,
  'language-not-supported': true,
  'language-missing': true,
  'hub-not-configured': true,
  'hub-not-permitted': true,
  'hub-session-renewing': true,
  'hub-unreachable': true,
  'images-not-supported': true,
  'model-not-available': true,
  'excluded-by-choice': true,
  'switched-off': true,
})

const isPlainFailure = oneOf<AiPlainFailureStatus>({ cancelled: true, busy: true, error: true, 'invalid-output': true })
const isConsentSubject = oneOf<'text' | 'images' | 'home'>({ text: true, images: true, home: true })
const isPersonLimit = oneOf<AiPersonLimit>({ 'runs-per-minute': true, 'tokens-per-day': true })
const isKnownLeftOut = oneOf<AiHomeLeftOut>({ declined: true, 'nobody-asked': true, other: true })
const isRefuser = oneOf<'guardrail' | 'model'>({ guardrail: true, model: true })
const isTranslateEngine = oneOf<AiTranslateResult['engine']>({ translator: true, model: true })

/** One field of a value that may be anything. */
export function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
const isStrings = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every((item) => typeof item === 'string')

/** `null` (no photos), or two numbers that let at least one photo through. */
export function isImageAbility(value: unknown): boolean {
  if (value === null) return true
  const maxPerRun = field(value, 'maxPerRun')
  const maxBytes = field(value, 'maxBytes')
  return isCount(maxPerRun) && maxPerRun >= 1 && isCount(maxBytes) && maxBytes >= 1
}

/** `null`: not limits. */
export function parseAiLimits(value: unknown): AiLimits | null {
  const contextTokens = field(value, 'contextTokens')
  const maxInputChars = field(value, 'maxInputChars')
  const maxOutputChars = field(value, 'maxOutputChars')
  const maxBatch = field(value, 'maxBatch')
  if (contextTokens !== null && !isCount(contextTokens)) return null
  if (!isCount(maxInputChars) || !isCount(maxOutputChars) || !isCount(maxBatch)) return null
  return { contextTokens, maxInputChars, maxOutputChars, maxBatch }
}

const ERROR: AiFailure = { status: 'error' }

/**
 * The failure an engine answered, rebuilt. `ownLimits` are the limits the run started with: a `too-long` without
 * readable limits of its own answers those.
 */
export function parseAiFailure(value: unknown, ownLimits: AiLimits): AiFailure {
  const status = field(value, 'status')
  if (isPlainFailure(status)) {
    const photo = field(value, 'photo')
    return status === 'error' && isStoredId(photo) ? { status, photo } : { status }
  }
  if (status === 'refused') {
    const by = field(value, 'by')
    return isRefuser(by) ? { status, by } : ERROR
  }
  if (status === 'too-long') return { status, limits: parseAiLimits(field(value, 'limits')) ?? ownLimits }
  if (status === 'limit-reached') {
    const retryAfterMs = field(value, 'retryAfterMs')
    const limit = field(value, 'limit')
    const reached: AiLimitReached = { status, retryAfterMs: isCount(retryAfterMs) ? retryAfterMs : null, ...(isPersonLimit(limit) ? { limit } : {}) }
    if (field(value, 'reason') !== 'quotas-resting') return reached
    const retryAt = field(value, 'retryAt')
    return { ...reached, reason: 'quotas-resting', retryAt: isCount(retryAt) ? retryAt : null }
  }
  if (status === 'consent-needed') {
    const reach = field(value, 'reach')
    const what = field(value, 'for')
    return isAiReach(reach) ? { status, reach, ...(isConsentSubject(what) ? { for: what } : {}) } : ERROR
  }
  if (status === 'unavailable') {
    const reason = field(value, 'reason')
    return isAiUnavailableReason(reason) ? { status, reason } : ERROR
  }
  return ERROR
}

/** Why the data of the house was left out. `null`: it was not. A word this build does not know still says that it was. */
export function parseHomeLeftOut(value: unknown): AiHomeLeftOut | null {
  if (value === undefined || value === null) return null
  return isKnownLeftOut(value) ? value : 'other'
}

/** The word a log line may carry for whatever an engine answered. Never the answer's own text. */
export function outcomeWord(value: unknown): string {
  const status = field(value, 'status')
  if (status === 'done') return 'done'
  return isPlainFailure(status) || status === 'refused' || status === 'too-long' || status === 'limit-reached' || status === 'consent-needed' || status === 'unavailable'
    ? status
    : 'malformed'
}

/** `null`: not the result of a text verb. */
export function parseAiText(value: unknown): AiTextResult | null {
  const text = field(value, 'text')
  const truncated = field(value, 'truncated')
  return typeof text === 'string' && typeof truncated === 'boolean' ? { text, truncated } : null
}

/** `null`: the engine gave no value at all. Whether the value fits the schema is the validator's question. */
export function parseAiValue(value: unknown): AiValueResult | null {
  return typeof value === 'object' && value !== null && 'value' in value ? { value: value.value } : null
}

/** `null`: not a translation of exactly `count` texts. All or nothing. */
export function parseAiTranslation(value: unknown, count: number): AiTranslateResult | null {
  const texts = field(value, 'texts')
  const engine = field(value, 'engine')
  return isStrings(texts) && texts.length === count && isTranslateEngine(engine) ? { texts: [...texts], engine } : null
}

/** What the app asked the output to be cut at. `undefined`: it did not ask. `null`: it asked for nonsense. */
export function parseOutputAsk(asked: unknown): number | undefined | null {
  if (asked === undefined) return undefined
  return typeof asked === 'number' && Number.isFinite(asked) && asked >= 1 ? Math.floor(asked) : null
}

export function isGenerateInput(input: AiGenerateInput): boolean {
  const instructions: unknown = input.instructions
  const prompt: unknown = input.prompt
  return typeof prompt === 'string' && (instructions === undefined || typeof instructions === 'string') && isStrings(input.languages)
}

/**
 * The longest id an answer of the person is kept under. A conversation's is its name of 200 characters under the app's
 * id, as JSON: six characters for each one that is escaped. A photo's is the app's own word.
 */
export const AI_STORED_ID_CHARS = 2000
export const isStoredId = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= AI_STORED_ID_CHARS

const isChatRole = oneOf<AiChatTurn['role']>({ person: true, assistant: true })

function parseChatTurn(turn: unknown): AiParsedChatTurn | null {
  const role = field(turn, 'role')
  const text = field(turn, 'text')
  const images = field(turn, 'images') ?? []
  // A photo whose id could not be kept could never be agreed to: the app is told now, and not asked about it for ever.
  if (!isChatRole(role) || typeof text !== 'string' || !isStrings(images) || !images.every(isStoredId)) return null
  return role === 'assistant' && images.length > 0 ? null : { role, text, images: [...images] }
}

export interface AiParsedChatTurn {
  readonly role: AiChatTurn['role']
  readonly text: string
  readonly images: readonly string[]
}

/** The conversation, rebuilt. `null`: not one, or its last turn is not the person's, so there is nothing to answer. */
export function parseChatTurns(input: AiChatInput): readonly AiParsedChatTurn[] | null {
  const turns: unknown = input.turns
  const instructions: unknown = input.instructions
  if (!Array.isArray(turns) || !isStrings(input.languages) || (instructions !== undefined && typeof instructions !== 'string')) return null
  const parsed = turns.map(parseChatTurn).filter((turn) => turn !== null)
  return parsed.length === turns.length && parsed.at(-1)?.role === 'person' ? parsed : null
}

export function isTranslateInput(input: AiTranslateInput): boolean {
  const context: unknown = input.context
  const from: unknown = input.from
  const to: unknown = input.to
  return isStrings(input.texts) && typeof from === 'string' && typeof to === 'string' && (context === undefined || typeof context === 'string')
}
