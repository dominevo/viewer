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

export type AiTask = 'generate' | 'translate' | 'chat'
export type AiVerb = 'generate' | 'structured' | 'stream' | 'translate' | 'chat'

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
  /** A chat found the sign-in to the hub run out. The shell renews it; the person asks again. Never an availability. */
  | 'hub-session-renewing'
  /** The hub is the engine and it is not connected. */
  | 'hub-unreachable'
  /** The chat has a photo and no engine that may answer it can look at photos. Without the photo it could run. */
  | 'images-not-supported'
  /** The model picked for this conversation (`choice`) is not one the hub offers this person now. Another is never used in its place. */
  | 'model-not-available'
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

/** What an engine takes of photos in a chat. */
export interface AiImageAbility {
  /** The most photos of one whole conversation. */
  readonly maxPerRun: number
  /** The most bytes of one photo, as it is sent. */
  readonly maxBytes: number
}

export interface AiCapabilities {
  /** `constrained`: the engine cannot emit anything outside the schema. `validated`: prompted, then checked. */
  readonly structured: 'constrained' | 'validated'
  /** `false`: `stream` delivers the whole text as one piece. */
  readonly incremental: boolean
  readonly offline: boolean
  /** `null`: the engine cannot look at photos. */
  readonly images: AiImageAbility | null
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
/** A task of its own, not a kind of `generate`: an engine may serve one and not the other, and the app must know before sending. */
export interface AiChatRequirement {
  readonly task: 'chat'
  /** BCP 47 tags of every language of the conversation and of the wanted answer. */
  readonly languages: readonly string[]
  /** `true` when ANY turn of the conversation has a photo, however old: the whole conversation is sent. */
  readonly images?: boolean
  readonly reach?: AiReachLimit
  /** Who answers. Absent: automatic. It never goes past what the person set on the Assistant page. */
  readonly choice?: AiAbilityPicks
  /** The same as in the chat it asks about: see `AiChatInput`. */
  readonly conversation?: string
  /** The turns the chat would have. They say which photos it has and whether there are earlier messages; no text is kept or sent. */
  readonly turns?: readonly AiChatTurn[]
}
export type AiRequirement = AiGenerateRequirement | AiTranslateRequirement | AiChatRequirement

/** What a model may be used for. The hub may name more; a word the shell does not know is not handed on. */
export type AiAbility = 'chat' | 'pictures' | 'talk' | 'read'

/**
 * What a person picked: `auto`, or the id of an `AiChatChoice`. Absent is `auto`. Looking at photos is no choice: a
 * photo goes to the picked model when it can look at photos, and to the hub's own for photos when it cannot. With this
 * device picked a photo never leaves it. A pick for another ability is refused, never left out in silence.
 */
export interface AiAbilityPicks {
  readonly chat?: string
}

/** Whose account a model runs on: the home's, or this person's own. */
export type AiOwner = 'house' | 'mine'

/** Who a person may pick for one ability. */
export interface AiAbilityChoices {
  readonly ability: AiAbility
  readonly choices: readonly AiChatChoice[]
  /** Who looks at a photo when the hub answers with a model that cannot. `null`: nobody. */
  readonly seeing: AiSeeing | null
}

/** The hub's own model for photos: nobody picks it. */
export interface AiSeeing {
  /** `null`: the hub did not say which model it is. */
  readonly label: string | null
  readonly reach: AiReach
  readonly provider: string | null
}

/** One who may answer a conversation. */
export interface AiChatChoice {
  /**
   * Opaque: keep it with the conversation and hand it back in `choice`. `device`, or the hub's own id of the model: the
   * one the hub's `getChoices` answers. An id that is not listed any more may be handed back too: it is then said to be
   * gone (`model-not-available`), and nobody answers in its place.
   */
  readonly id: string
  /** What the person reads, in their language or in the hub's words. */
  readonly label: string
  /** Where the text goes. `null`: the hub has not said. */
  readonly reach: AiReach | null
  /** The kind of provider behind it, in the hub's words. */
  readonly provider: string | null
  /** `null`: it cannot look at photos, or has not said that it can. */
  readonly images: AiImageAbility | null
  /** What it may be used for; one the hub does not name is off. */
  readonly abilities: readonly AiAbility[]
  /** What else the hub lets this model do, in the hub's own words; the shell acts on none of them. */
  readonly features: readonly string[]
  readonly contextTokens: number | null
  /** Whether `ext` of a chat reaches it. */
  readonly takesExt: boolean
  /** Whose account it runs on. `null`: none, it is this device. */
  readonly owner: AiOwner | null
  /** Its provider may use what is sent to improve its models. The shell's sheet says so when it asks. */
  readonly usesYourData: boolean
  /** What `availability` answers to the same requirement with this one picked: why it cannot be used, or what it needs first. */
  readonly availability: AiAvailability
}

export type AiJsonValue = string | number | boolean | null | readonly AiJsonValue[] | AiJsonObject
export interface AiJsonObject {
  readonly [key: string]: AiJsonValue
}
/** A line of the hub's answer whose type the shell does not know. */
export interface AiChatLine extends AiJsonObject {
  readonly type: string
}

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

export interface AiChatTurn {
  readonly role: 'person' | 'assistant'
  readonly text: string
  /** Kit image ids, on a turn of the person only. Never bytes. */
  readonly images?: readonly string[]
}
export interface AiChatProgress {
  /** `thinking`: the run started and no word has come. `writing`: `text` is what has been written. */
  readonly phase: 'thinking' | 'writing'
  /** The whole text so far; empty while thinking. */
  readonly text: string
}
export interface AiChatInput {
  readonly instructions?: string
  /** The conversation, oldest first. The last turn is the person's: the one to answer. */
  readonly turns: readonly AiChatTurn[]
  /** BCP 47 tags of every language of the conversation and of the wanted answer. */
  readonly languages: readonly string[]
  /** Reduced to the engine's own limit before the run. */
  readonly maxOutputChars?: number
  readonly reach?: AiReachLimit
  /** Who answers; that one, or the chat fails with the reason. Absent: automatic. A photo: see `AiAbilityPicks`. */
  readonly choice?: AiAbilityPicks
  /**
   * The app's own name for this conversation, 1 to 200 characters, the same for as long as it lasts. The shell keeps by
   * it what the person agreed to HERE: each photo that goes online, and that the earlier messages leave this device.
   * An app without it cannot send a photo online, and must not take a conversation from this device to the hub.
   * The hub is told the name too, with a chat it answers: make it one that says nothing about the person.
   */
  readonly conversation?: string
  /** For the hub, untouched: a plain JSON object of at most 64 KiB. The result says whether it was sent. */
  readonly ext?: AiJsonObject
  readonly onProgress: (progress: AiChatProgress) => void
  /** Every line of the hub's answer whose type the shell does not know, in its place among the others. */
  readonly onLine?: (line: AiChatLine) => void
}

export type AiPlainFailureStatus = 'cancelled' | 'busy' | 'error' | 'invalid-output'
export interface AiPlainFailure {
  readonly status: AiPlainFailureStatus
  /** With `error`: the image id of the first photo that could not be read, so that nothing was sent. */
  readonly photo?: string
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
  /** The free quotas of everyone who may answer are used up. Absent: it is the person's own limit. */
  readonly reason?: 'quotas-resting'
  /** With `reason`: when the first one is there again, as a time in milliseconds. `null`: not known. */
  readonly retryAt?: number | null
  /** Which limit of the person it is, when the hub says it. */
  readonly limit?: AiPersonLimit
}
/** A limit of one person on the hub. */
export type AiPersonLimit = 'runs-per-minute' | 'tokens-per-day'
export interface AiRunConsentNeeded {
  readonly status: 'consent-needed'
  readonly reach: AiReach
  /**
   * What of a chat was not agreed to. `text`, `images`: `requestConsent` asks. `home`: the model wanted to read the
   * home and the shell's sheet got no answer; the same chat asks again. Absent for every other run.
   */
  readonly for?: 'text' | 'images' | 'home'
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

export interface AiChatResult extends AiTextResult {
  /** How many of the oldest turns the engine did not get, because the conversation did not fit. */
  readonly droppedTurns: number
  /** There only when the chat had an `ext`. `not-taken`: this device answered, or a hub that does not read one. */
  readonly ext?: 'sent' | 'not-taken'
  /**
   * The model wanted to read the data of the house and answered without a part of it. Absent: nothing was left out. It is
   * a fact for the person to know, not a failure.
   */
  readonly homeLeftOut?: AiHomeLeftOut
}
/** `declined`: the person said no. `nobody-asked`: there was nobody to ask. `other`: a later hub, for a reason of its own. */
export type AiHomeLeftOut = 'declined' | 'nobody-asked' | 'other'
/** The id is the one of its `AiChatChoice`. */
export interface AiAnsweredBy {
  readonly id: string
  readonly label: string
}

export interface AiDoneHead {
  readonly status: 'done'
  readonly reach: AiReach
  /** The model of the hub that answered, when the hub names it: for every verb. */
  readonly answeredBy?: AiAnsweredBy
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
  /** One answer to a whole conversation. When it does not fit, the oldest exchanges are left out, never the last turn. */
  chat(input: AiChatInput): AiRun<AiChatResult>
  /**
   * Who may be picked, per ability; today that is `chat`. An ability is listed only while one of its choices can be used,
   * so that an app draws no setting without an engine. Never sends text, as `availability`. Read it again when
   * `revision` rises.
   */
  chatChoices(requirement: AiChatRequirement): readonly AiAbilityChoices[]
  /** The shell's page where the person changes this app's AI switch. */
  openSettings(): void
}
