/**
 * kit-ai-hub-wire — what the hub's `ai-assist` capability answers, read into the contract's own words
 * (planning#1520). Pure: a value in, a value out, nothing called and nothing logged.
 *
 * The hub may be of another version, so no answer is believed by its type. Each is read field by field; what is
 * not one of the hub's words is `error` for a run and "the read failed" for the status. No free text of the hub
 * (an error message, a reason it made up) is copied anywhere: it may quote the person's text.
 *
 * How a hub that REFUSES TO ANSWER is told apart, by the error of the call:
 * - no such procedure (a hub before the capability), or the capability with no provider: `not-supported`;
 * - `FORBIDDEN` (the person does not hold the feature): `hub-not-permitted`;
 * - a rejection with no answer of the hub in it (the transport failed the call when its socket closed):
 *   `hub-unreachable`, whatever the connection state says at that instant;
 * - anything else is a failed call, never "not configured".
 *
 * The hub's FIXED BOUNDS on a run's input are repeated here (`AI_HUB_BOUNDS`, the language tag), because the hub
 * answers a breach of them as a refused call with no word of the contract in it. They are the bounds of
 * `ai-assist.cap.ts` on the hub; one that grows there is only reached once it grows here.
 */
import { isForbiddenError } from '../auth/forbidden.js'
import { isMissingProcedureError, trpcErrorCode } from '../auth/missing-procedure.js'
import type {
  AiEngineLanguage,
  AiEngineOutcome,
  AiEngineTextRequest,
  AiEngineTranslateRequest,
  AiEngineUnavailable,
  AiHubEngineStatus,
  AiHubReach,
  AiHubReady,
} from './kit-ai-engine.js'
import { isAiHubReach, parseHubChat } from './kit-ai-hub-offer.js'
import { field, parseAiFailure, parseAiLimits, parseAiText } from './kit-ai-parse.js'
import type { AiFailure, AiLimits, AiTextResult, AiTranslateResult, AiValueResult } from './kit-ai-types.js'

const ERROR: AiFailure = { status: 'error' }

export const HUB_NOT_SUPPORTED: AiEngineUnavailable = { state: 'unavailable', reason: 'not-supported' }
export const HUB_NOT_PERMITTED: AiEngineUnavailable = { state: 'unavailable', reason: 'hub-not-permitted' }
export const HUB_UNREACHABLE: AiEngineUnavailable = { state: 'unavailable', reason: 'hub-unreachable' }

/** Whether a text the person agreed to send as far as `accepted` may travel `actual`. Cloud covers local. */
export const hubReachCovered = (accepted: AiHubReach, actual: AiHubReach): boolean => accepted === 'hub-cloud' || actual === 'hub-local'

/** The reasons the hub's read may give. Every other reason of the contract belongs to the shell. */
const isStatusReason = (value: unknown): value is 'hub-not-configured' | 'hub-not-permitted' => value === 'hub-not-configured' || value === 'hub-not-permitted'
/** The reasons a run of the hub may end with. */
export const isHubRunReason = (value: unknown): value is 'hub-not-configured' | 'hub-not-permitted' | 'language-not-supported' =>
  isStatusReason(value) || value === 'language-not-supported'

function hubLanguages(value: unknown): readonly AiEngineLanguage[] | null | undefined {
  if (value === null) return null
  if (!Array.isArray(value)) return undefined
  const tags = value.filter((tag): tag is string => typeof tag === 'string')
  return tags.length === value.length ? tags.map((tag) => ({ tag, state: 'ready' })) : undefined
}

/** `null`: not an answer of `getAvailability`. The read failed; it is never read as "not configured". */
export function parseHubAvailability(value: unknown): AiHubEngineStatus | null {
  const state = field(value, 'state')
  if (state === 'unknown') return { state: 'unknown' }
  if (state === 'unavailable') {
    const reason = field(value, 'reason')
    return isStatusReason(reason) ? { state: 'unavailable', reason } : null
  }
  if (state !== 'available') return null
  const reach = field(value, 'reach')
  const limits = parseAiLimits(field(value, 'limits'))
  const structured = field(field(value, 'capabilities'), 'structured')
  const languages = hubLanguages(field(value, 'languages'))
  if (!isAiHubReach(reach) || limits === null || limits.maxOutputChars < 1 || languages === undefined) return null
  if (structured !== 'constrained' && structured !== 'validated') return null
  const ready: AiHubReady = {
    state: 'ready',
    reach,
    limits,
    // The hub answers a run in one piece and is never there without a connection, whatever it says of itself.
    // Photos go with a chat, which has an offer of its own (`chat`).
    capabilities: { structured, incremental: false, offline: false, images: null },
    languages,
    // The hub bounds its own runs per person and answers `busy` as a value.
    oneRunAtATime: false,
    chat: parseHubChat(field(value, 'chat'), limits),
  }
  return ready
}

/** What `data` of a tRPC error says about the route to the capability's provider. */
function capRouteReason(error: unknown): unknown {
  const direct = field(field(error, 'data'), 'capRouteReason')
  return direct ?? field(field(field(error, 'shape'), 'data'), 'capRouteReason')
}

/** The hub has no such capability: an older hub, or one without an addon that provides it. */
export function isHubWithoutAssist(error: unknown): boolean {
  const reason = capRouteReason(error)
  return isMissingProcedureError(error) || reason === 'no-provider' || reason === 'cap-unknown'
}

/** What a rejected read says the engine is. `null`: the read failed. */
export function hubStatusOfError(error: unknown): AiHubEngineStatus | null {
  if (isHubWithoutAssist(error)) return HUB_NOT_SUPPORTED
  if (isForbiddenError(error)) return HUB_NOT_PERMITTED
  return null
}

/**
 * What the transport's error was made FROM when a socket went: the socket's own `close` or `error` event, or the
 * transport's error for a socket that closed or never opened. Any other cause is a failure on this side (an
 * answer the transformer could not read, a message that could not be written), which is an `error`.
 */
function isSocketGone(cause: unknown): boolean {
  if (field(cause, 'name') === 'TRPCWebSocketClosedError') return true
  const type = field(cause, 'type')
  return !(cause instanceof Error) && (type === 'close' || type === 'error')
}

/**
 * The call ended with no answer of the hub in it, because its socket went. The transport fails every call in
 * flight when the socket closes, before the connection state changes, with its own error whose cause is that
 * close. An answer of the hub always carries a code and is never this.
 */
export function isHubUnanswered(error: unknown): boolean {
  return field(error, 'name') === 'TRPCClientError' && trpcErrorCode(error) === null && isSocketGone(field(error, 'cause'))
}

/** How a run ends when its call was rejected. `connected` is the link as it is NOW. */
export function hubFailureOfError(error: unknown, connected: boolean): AiFailure {
  if (isHubWithoutAssist(error)) return { status: 'unavailable', reason: 'not-supported' }
  if (isForbiddenError(error)) return { status: 'unavailable', reason: 'hub-not-permitted' }
  if (isHubUnanswered(error)) return { status: 'unavailable', reason: 'hub-unreachable' }
  return connected ? ERROR : { status: 'unavailable', reason: 'hub-unreachable' }
}

/** A failure the hub answered, rebuilt from the hub's own words. A word that is the shell's to say is `error`. */
export function hubFailure(answer: unknown, limits: AiLimits): AiFailure {
  const failure = parseAiFailure(answer, limits)
  if (failure.status === 'unavailable') return isHubRunReason(failure.reason) ? failure : ERROR
  if (failure.status === 'consent-needed') return isAiHubReach(failure.reach) ? failure : ERROR
  return failure
}

/**
 * The part of a `done` answer that carries the result, or the failure the answer is. A `done` whose text went
 * further than the person accepted is not handed to the app as if nothing happened: it is `error`.
 */
function doneOrFailure(answer: unknown, accepted: AiHubReach, limits: AiLimits): AiFailure | null {
  if (field(answer, 'status') !== 'done') return hubFailure(answer, limits)
  const reach = field(answer, 'reach')
  return isAiHubReach(reach) && hubReachCovered(accepted, reach) ? null : ERROR
}

export function hubTextOutcome(answer: unknown, accepted: AiHubReach, limits: AiLimits): AiEngineOutcome<AiTextResult> {
  const failure = doneOrFailure(answer, accepted, limits)
  if (failure !== null) return failure
  const result = field(answer, 'result')
  const text = field(result, 'kind') === 'text' ? parseAiText(result) : null
  return text === null ? ERROR : { status: 'done', value: text }
}

export function hubValueOutcome(answer: unknown, accepted: AiHubReach, limits: AiLimits): AiEngineOutcome<AiValueResult> {
  const failure = doneOrFailure(answer, accepted, limits)
  if (failure !== null) return failure
  const result = field(answer, 'result')
  const value = field(result, 'value')
  if (field(result, 'kind') !== 'value' || typeof value !== 'object' || value === null) return ERROR
  return { status: 'done', value: { value } }
}

/** All or nothing: one text per text asked, or `error`. */
export function hubTranslateOutcome(answer: unknown, accepted: AiHubReach, limits: AiLimits, count: number): AiEngineOutcome<AiTranslateResult> {
  const failure = doneOrFailure(answer, accepted, limits)
  if (failure !== null) return failure
  const texts = field(answer, 'texts')
  if (!Array.isArray(texts) || texts.length !== count || field(answer, 'engine') !== 'model') return ERROR
  const strings = texts.filter((text): text is string => typeof text === 'string')
  return strings.length === count ? { status: 'done', value: { texts: strings, engine: 'model' } } : ERROR
}

/**
 * Whether a run's outcome says the hub's facts are not what the engine last read: it reads them again. A sign-in
 * that ran out says nothing of them, and a read with the same token would be refused too.
 */
export function hubOutcomeIsNews(outcome: AiEngineOutcome<unknown>): boolean {
  if (outcome.status === 'unavailable') return outcome.reason !== 'hub-session-renewing'
  return outcome.status === 'consent-needed'
}

/** The hub's fixed bounds on the input of a run, in UTF-16 units as the hub counts them. */
export const AI_HUB_BOUNDS = { instructionsChars: 20_000, promptChars: 200_000, contextChars: 20_000, textChars: 200_000, texts: 200, tagChars: 35 } as const

const HUB_LANGUAGE_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/
const NO_LANGUAGE: AiFailure = { status: 'unavailable', reason: 'language-not-supported' }

/** Whether the hub can read this as a language: `en`, `pt-BR`, `zh-Hant-TW`. */
export const isHubLanguageTag = (tag: unknown): boolean => typeof tag === 'string' && tag.length <= AI_HUB_BOUNDS.tagChars && HUB_LANGUAGE_TAG.test(tag)

/**
 * `too-long` by a fixed bound of the hub. It names the bound that was passed, in place of the policy's figure for
 * the same thing: the policy's is far below it and was not what refused this input.
 */
const tooLong = (limits: AiLimits, passed: Partial<Pick<AiLimits, 'maxInputChars' | 'maxBatch'>>): AiFailure => ({ status: 'too-long', limits: { ...limits, ...passed } })

/** What a text run is answered WITHOUT being sent, or `null` when the hub would take it. */
export function hubTextRefusal(request: AiEngineTextRequest, limits: AiLimits): AiFailure | null {
  if (!request.languages.every(isHubLanguageTag)) return NO_LANGUAGE
  if ((request.instructions?.length ?? 0) > AI_HUB_BOUNDS.instructionsChars) return tooLong(limits, { maxInputChars: AI_HUB_BOUNDS.instructionsChars })
  if (request.prompt.length > AI_HUB_BOUNDS.promptChars) return tooLong(limits, { maxInputChars: AI_HUB_BOUNDS.promptChars })
  return null
}

/** What a translation is answered WITHOUT being sent, or `null` when the hub would take it. */
export function hubTranslateRefusal(request: AiEngineTranslateRequest, limits: AiLimits): AiFailure | null {
  if (!isHubLanguageTag(request.from) || !isHubLanguageTag(request.to)) return NO_LANGUAGE
  if (request.texts.length > AI_HUB_BOUNDS.texts) return tooLong(limits, { maxBatch: AI_HUB_BOUNDS.texts })
  if ((request.context?.length ?? 0) > AI_HUB_BOUNDS.contextChars) return tooLong(limits, { maxInputChars: AI_HUB_BOUNDS.contextChars })
  if (request.texts.some((text) => text.length > AI_HUB_BOUNDS.textChars)) return tooLong(limits, { maxInputChars: AI_HUB_BOUNDS.textChars })
  return null
}

/** The translations of the texts that were sent, back at the places of the texts asked; an empty text stays empty. */
export function hubTranslationsInPlace(asked: readonly string[], translated: readonly string[]): readonly string[] {
  const sentBefore = (index: number): number => asked.slice(0, index).filter((text) => text !== '').length
  return asked.map((text, index) => (text === '' ? '' : (translated[sentBefore(index)] ?? '')))
}
