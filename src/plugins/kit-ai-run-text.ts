/**
 * kit-ai-run-text — the parts of a run that are plain arithmetic on text (planning#1520): what a text verb asks of
 * an engine, how an answer is cut, and what a run that cannot start answers. Used by `kit-ai-run.ts` and
 * `kit-ai-chat.ts` only.
 */
import type { AiChosenEngine } from './kit-ai-choice.js'
import { tooManyPhotos } from './kit-ai-consent-items.js'
import type { AiEngine, AiEngineRun } from './kit-ai-engine.js'
import type { AiChatLogFacts } from './kit-ai-log.js'
import { isGenerateInput, parseAiText, parseOutputAsk } from './kit-ai-parse.js'
import type { AiAvailability, AiCapabilities, AiFailure, AiGenerateInput, AiLimits, AiReach, AiRequirement, AiTextResult } from './kit-ai-types.js'

/** What a run did with the engine's answer: the payload for the app, or a failure. */
export interface Accepted<T> {
  readonly ok: true
  readonly value: T
  readonly outputChars: number
  /** Where the text really went, when the engine said it. Absent: where the choice said it would go. */
  readonly reach?: AiReach
}
export interface Rejected {
  readonly ok: false
  readonly failure: AiFailure
}
export type Checked<T> = Accepted<T> | Rejected

export const AI_ERROR: AiFailure = { status: 'error' }
export const reject = (failure: AiFailure): Rejected => ({ ok: false, failure })

/** What a run answers when the availability is not `available`. */
export function refusalOf(availability: AiAvailability, chosen: AiChosenEngine | null): AiFailure {
  if (availability.state === 'consent-needed') {
    const need = chosen?.consent ?? null
    // Nobody can agree to it: `consent-needed` would have the app ask for ever.
    if (chosen !== null && tooManyPhotos(chosen.consent)) return { status: 'too-long', limits: chosen.limits }
    const what = need === null || typeof need === 'string' ? {} : { for: need.photos === null ? ('text' as const) : ('images' as const) }
    return { status: 'consent-needed', reach: availability.reach, ...what }
  }
  if (availability.state === 'unavailable') return { status: 'unavailable', reason: availability.reason }
  // Still preparing, or not known: the contract has no status for a run in that state. The app reads `availability`.
  return AI_ERROR
}

/** What a run tells the runner's bounds. It counts only for a plan with a `ceilingMs`. */
export interface AiRunPace {
  /** A piece of the answer came: the wait for the next one starts again. */
  heard(): void
  /** The person is being asked: no bound of the answer runs meanwhile. `over` is called when they have not answered within `AI_CONSENT_HOLD_MS`. */
  hold(over: () => void): void
  /** The question is over: every bound starts again. */
  go(): void
}

/** One verb's run, as the runner drives it. */
export interface RunPlan<TSchema, T> {
  readonly requirement: AiRequirement
  readonly inputChars: number
  readonly batch: number
  readonly tooLong: (limits: AiLimits, capabilities: AiCapabilities) => boolean
  /**
   * Set for an answer that comes in pieces: the most all of it may take. `AI_RUN_TIMEOUT_MS` is then the longest
   * wait for the next piece. Absent: `AI_RUN_TIMEOUT_MS` bounds the whole run.
   */
  readonly ceilingMs?: number
  /** Starts the engine. `null`: this engine has no such run. `isOpen` is false once the run has settled. */
  readonly launch: (engine: AiEngine<TSchema>, chosen: AiChosenEngine, isOpen: () => boolean, pace: AiRunPace) => AiEngineRun<unknown> | null
  /** Reads what the engine answered as its value. Runs while the run is still open, before it settles. */
  readonly check: (value: unknown, chosen: AiChosenEngine) => Checked<T>
  /** A chat's counts for the log, as they stand when the line is written. */
  readonly chatFacts?: () => AiChatLogFacts
}

/** The part of a text verb's plan that does not depend on the verb. */
export interface TextPlan {
  readonly requirement: AiRequirement
  readonly inputChars: number
  readonly batch: 1
  readonly tooLong: (limits: AiLimits) => boolean
  /** The output the engine is asked for: what the app wants, never more than the engine gives. */
  readonly max: (limits: AiLimits) => number
}

/**
 * `null`: the input is not what a text verb takes, or it asks for an output limit that is not a positive number.
 * Such a limit is the app's mistake and is answered as one: it is never read as "no limit".
 */
export function textPlan(input: AiGenerateInput): TextPlan | null {
  if (!isGenerateInput(input)) return null
  const asked = parseOutputAsk(input.maxOutputChars)
  if (asked === null) return null
  const inputChars = (input.instructions?.length ?? 0) + input.prompt.length
  return {
    requirement: { task: 'generate', languages: input.languages, ...(input.reach === undefined ? {} : { reach: input.reach }) },
    inputChars,
    batch: 1,
    tooLong: (limits) => inputChars > limits.maxInputChars,
    max: (limits) => Math.min(asked ?? limits.maxOutputChars, limits.maxOutputChars),
  }
}

/** Cut to `max` characters without leaving half of a surrogate pair at the end. */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text
  const last = text.charCodeAt(max - 1)
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max)
}

export function checkText(value: unknown, max: number): Checked<AiTextResult> {
  const result = parseAiText(value)
  if (result === null) return reject(AI_ERROR)
  const text = cut(result.text, max)
  return { ok: true, value: { text, truncated: result.truncated || text.length < result.text.length }, outputChars: text.length }
}
