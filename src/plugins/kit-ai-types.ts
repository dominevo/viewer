/**
 * kit-ai-types — the contract of the shell's AI hook, version 1 (planning#1520). Types only: nothing here runs,
 * and nothing is exported from the kit yet.
 *
 * The rules the shapes carry:
 * - every outcome is a value: a run never throws and its promise never rejects;
 * - an app never names an engine or a model, it reads `reach` (where the text goes);
 * - `unknown` is its own availability, never drawn as "not available";
 * - the schema of a structured answer and its validator come from the hub's published types. They are not published
 *   yet, so the schema is a type parameter here and the validator is injected into the runner (`kit-ai-run.ts`).
 */

/** Where the text of a run goes: stays on this device, to the hub, or to the hub and from there to an online service. */
export type AiReach = 'device' | 'hub-local' | 'hub-cloud'

/** What the calling app allows. An app narrows, it never widens. */
export type AiReachLimit = 'any' | 'device-only'

/** What the person picked in the shell: device first then hub, only this device, or the hub. */
export type AiEngineChoice = 'automatic' | 'device' | 'hub'

export type AiTask = 'generate' | 'translate'
export type AiVerb = 'generate' | 'structured' | 'stream' | 'translate'

/** Why nothing can run. Each one has a different next step for the person. */
export type AiUnavailableReason =
  /** No engine serves this task here: no device engine and a hub without the capability. */
  | 'not-supported'
  /** The system has a model, this device cannot run it. */
  | 'device-not-eligible'
  /** The system model is switched off in the system settings. */
  | 'system-setting-off'
  /** No engine serves a language of the request. */
  | 'language-not-supported'
  /** Supported, and the system has not downloaded it. */
  | 'language-missing'
  /** The hub has no model for people. */
  | 'hub-not-configured'
  /** The person does not hold the feature on the hub. */
  | 'hub-not-permitted'
  /** The hub is the engine and it is not connected. */
  | 'hub-unreachable'
  /** The person's engine choice and the app's reach limit leave nothing. */
  | 'excluded-by-choice'
  /** The person switched AI off for this app. */
  | 'switched-off'

export interface AiLimits {
  /** Tokens of prompt plus answer; `null` when the engine does not say. */
  readonly contextTokens: number | null
  readonly maxInputChars: number
  readonly maxOutputChars: number
  /** The most texts one `translate` takes. */
  readonly maxBatch: number
}

export interface AiCapabilities {
  /** `constrained`: the engine cannot emit anything outside the schema. `validated`: prompted, then checked. */
  readonly structured: 'constrained' | 'validated'
  /** `false`: `stream` delivers the whole text as one piece. */
  readonly incremental: boolean
  readonly offline: boolean
}

export interface AiAvailable {
  readonly state: 'available'
  readonly reach: AiReach
  readonly limits: AiLimits
  readonly capabilities: AiCapabilities
}
/** The engine is fixed and the person has not agreed to its reach: the app calls `requestConsent` from a tap. */
export interface AiConsentNeeded {
  readonly state: 'consent-needed'
  readonly reach: AiReach
}
/**
 * A model or a language is being made ready; it resolves alone. The reach is that of the engine that is preparing:
 * `device` for a download on this device, the hub's own when the hub says a language of its model is not ready yet.
 */
export interface AiPreparing {
  readonly state: 'preparing'
  readonly reach: AiReach
}
export interface AiUnavailable {
  readonly state: 'unavailable'
  readonly reason: AiUnavailableReason
}
/** An engine, or the stored consent, has not answered. A skeleton, then Retry: never "not available". */
export interface AiUnknown {
  readonly state: 'unknown'
}
export type AiAvailability = AiAvailable | AiConsentNeeded | AiPreparing | AiUnavailable | AiUnknown

export interface AiGenerateRequirement {
  readonly task: 'generate'
  /** BCP 47 tags of every language of the prompt and of the wanted answer. */
  readonly languages: readonly string[]
  readonly reach?: AiReachLimit
}
export interface AiTranslateRequirement {
  readonly task: 'translate'
  readonly from: string
  readonly to: string
  readonly reach?: AiReachLimit
}
export type AiRequirement = AiGenerateRequirement | AiTranslateRequirement

export interface AiGenerateInput {
  readonly instructions?: string
  readonly prompt: string
  /** BCP 47 tags of every language in the prompt and of the wanted answer. */
  readonly languages: readonly string[]
  /** Reduced to the engine's own limit before the run. */
  readonly maxOutputChars?: number
  readonly reach?: AiReachLimit
}
export interface AiStructuredInput<TSchema> extends AiGenerateInput {
  readonly schema: TSchema
}
export interface AiStreamInput extends AiGenerateInput {
  /** The whole text so far, so a listener that misses one piece misses nothing. */
  readonly onText: (textSoFar: string) => void
}
export interface AiTranslateInput {
  readonly texts: readonly string[]
  readonly from: string
  readonly to: string
  /** The sentence a single word came from; used by an engine that can. */
  readonly context?: string
  readonly reach?: AiReachLimit
}

export type AiPlainFailureStatus = 'cancelled' | 'busy' | 'error' | 'invalid-output'
export interface AiPlainFailure {
  readonly status: AiPlainFailureStatus
}
export interface AiRefused {
  readonly status: 'refused'
  readonly by: 'guardrail' | 'model'
}
export interface AiTooLong {
  readonly status: 'too-long'
  readonly limits: AiLimits
}
export interface AiLimitReached {
  readonly status: 'limit-reached'
  readonly retryAfterMs: number | null
}
export interface AiRunConsentNeeded {
  readonly status: 'consent-needed'
  readonly reach: AiReach
}
export interface AiRunUnavailable {
  readonly status: 'unavailable'
  readonly reason: AiUnavailableReason
}
export type AiFailure = AiPlainFailure | AiRefused | AiTooLong | AiLimitReached | AiRunConsentNeeded | AiRunUnavailable

export interface AiTextResult {
  readonly text: string
  /** The answer was cut at the output limit. */
  readonly truncated: boolean
}
export interface AiValueResult {
  /** Checked against the schema by the shell; the app still parses it. */
  readonly value: unknown
}
export interface AiTranslateResult {
  /** One per input text, in the same order. All or nothing. */
  readonly texts: readonly string[]
  /** `model`: a language model translated, not a translation engine. An app labels the text accordingly. */
  readonly engine: 'translator' | 'model'
}

export interface AiDoneHead {
  readonly status: 'done'
  readonly reach: AiReach
}
export type AiDone<T> = AiDoneHead & T

/** One run: its result, and the way to stop it. `cancel` after the end does nothing. */
export interface AiRun<T> {
  readonly result: Promise<AiDone<T> | AiFailure>
  cancel(): void
}

export type AiConsentAnswer = 'granted' | 'declined'

/** What `useKitAi()` will return. Apps detect `typeof kit.useKitAi === 'function'`. */
export interface KitAi<TSchema> {
  /** Never asks for consent, never downloads, never sends text. */
  availability(requirement: AiRequirement): AiAvailability
  /** Rises when an answer of `availability` may have changed: read it again. */
  readonly revision: number
  /** Only from a tap. */
  requestConsent(requirement: AiRequirement): Promise<AiConsentAnswer>
  generate(input: AiGenerateInput): AiRun<AiTextResult>
  structured(input: AiStructuredInput<TSchema>): AiRun<AiValueResult>
  stream(input: AiStreamInput): AiRun<AiTextResult>
  translate(input: AiTranslateInput): AiRun<AiTranslateResult>
  /** The shell's page where the person changes this app's AI switch. */
  openSettings(): void
}
