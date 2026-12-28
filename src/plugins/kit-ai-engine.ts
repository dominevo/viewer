/**
 * kit-ai-engine — what one AI engine is to the shell (planning#1520): a device model, a device translation engine,
 * the hub. Each will implement this later; the specs use fakes.
 *
 * - `status()` is a snapshot. It never asks for consent, never downloads and never sends text. A status the engine
 *   has not learned yet is `unknown`, and an engine never turns that into "unavailable".
 * - A ready status names the reach its text travels (the consent the person must have given), its limits, the
 *   languages it declares, and whether it takes one run at a time.
 * - A run answers a value and can be stopped. An engine that throws or rejects is the runner's problem
 *   (`kit-ai-run.ts`), not the app's.
 *
 * RULE FOR AN IMPLEMENTER: a refusal or a failure of ONE text must never change what `status()` answers. `status()`
 * describes the engine, not its last run. If a device engine answered "unavailable" after refusing a text, the
 * app's retry of the same text would, in automatic mode, be chosen for the hub: the text the device refused would
 * leave the device without the person having asked for it. A refused text is refused again by the same engine.
 * (`kit-ai-run.spec.ts` holds the runner's side of this: a retry after a device refusal goes to the device.)
 *
 * A one-at-a-time engine's result must settle after a cancel too: the runner keeps the engine taken until it does.
 */
import type { AiChatDestination, AiChatGrant } from './kit-ai-consent.js'
import { field, isAiReach, isAiUnavailableReason, isImageAbility, parseAiLimits } from './kit-ai-parse.js'
import type {
  AiAbility,
  AiCapabilities,
  AiChatLine,
  AiChatTurn,
  AiFailure,
  AiImageAbility,
  AiJsonObject,
  AiLimits,
  AiReach,
  AiTask,
  AiTextResult,
  AiTranslateResult,
  AiUnavailableReason,
  AiValueResult,
} from './kit-ai-types.js'

export type AiEngineId = 'device-model' | 'device-translator' | 'hub'
export type AiEnginePlace = 'device' | 'hub'
export type AiHubReach = Exclude<AiReach, 'device'>

/** The reasons an engine itself can give. The language, choice and switch reasons belong to the engine choice. */
export type AiEngineUnavailableReason = Extract<
  AiUnavailableReason,
  'not-supported' | 'device-not-eligible' | 'system-setting-off' | 'hub-not-configured' | 'hub-not-permitted' | 'hub-unreachable'
>

/** `missing`: supported, not downloaded. `preparing`: downloading now. */
export type AiEngineLanguageState = 'ready' | 'missing' | 'preparing'
export interface AiEngineLanguage {
  /** A BCP 47 tag. */
  readonly tag: string
  readonly state: AiEngineLanguageState
}

export interface AiEngineReady<TReach extends AiReach> {
  readonly state: 'ready'
  readonly reach: TReach
  readonly limits: AiLimits
  readonly capabilities: AiCapabilities
  /** `null`: the engine does not declare its languages. */
  readonly languages: readonly AiEngineLanguage[] | null
  /** The engine refuses a second run while one is going. */
  readonly oneRunAtATime: boolean
}
export interface AiEnginePreparing {
  readonly state: 'preparing'
}
export interface AiEngineUnavailable {
  readonly state: 'unavailable'
  readonly reason: AiEngineUnavailableReason
}
export interface AiEngineUnknown {
  readonly state: 'unknown'
}
export type AiDeviceEngineStatus = AiEngineReady<'device'> | AiEnginePreparing | AiEngineUnavailable | AiEngineUnknown
/**
 * The hub was not asked, because the person's choice sends no run there (the assistant is off, or "only this
 * device"). It is NOT `unknown`: nothing is on its way, and no answer will come while the choice stands.
 */
export interface AiEngineNotInUse {
  readonly state: 'not-in-use'
}
/**
 * What the hub offers for a chat. It is separate from the ready status, which describes a text run: a chat, and a
 * chat with photos, may each go to another model, with its own reach and limits.
 */
export interface AiHubChat {
  readonly limits: AiLimits
  /** The most turns a request may have. */
  readonly maxTurns: number
  /** Where a chat without photos goes. */
  readonly text: AiChatDestination
  /** Where a chat with photos goes, and how many it takes. `null`: the hub cannot look at photos. */
  readonly images: AiHubChatPhotos | null
  /** The models a person may pick one of. Empty: this hub lists none, and only its default answers. */
  readonly models: readonly AiHubChatModel[]
  /** The hub reads what an app sends along (`ext`). One that does not would refuse the whole request. */
  readonly takesExt: boolean
}
/** A model as the hub calls it, and as a person reads it. */
export interface AiHubModelName {
  readonly id: string
  readonly label: string
}
/** One model of the hub. It has one destination, for texts and for photos. It may look at photos and not chat. */
export interface AiHubChatModel extends AiHubModelName {
  /** One the hub does not name is off. */
  readonly abilities: readonly AiAbility[]
  readonly features: readonly string[]
  readonly limits: AiLimits
  readonly text: AiChatDestination
  readonly images: AiHubChatPhotos | null
}
export interface AiHubChatPhotos {
  readonly destination: AiChatDestination
  readonly ability: AiImageAbility
  /** The most bytes of all the photos of one request. */
  readonly maxTotalBytes: number
}
export interface AiHubReady extends AiEngineReady<AiHubReach> {
  /** `null`: this hub serves no chat. */
  readonly chat: AiHubChat | null
}
export type AiHubEngineStatus = AiHubReady | AiEngineUnavailable | AiEngineUnknown | AiEngineNotInUse

export interface AiEngineTextRequest {
  readonly instructions: string | null
  readonly prompt: string
  readonly languages: readonly string[]
  /** Already reduced to the engine's limit. */
  readonly maxOutputChars: number
  /** The reach the person agreed to. An engine whose reach has grown since refuses with `consent-needed`. */
  readonly reach: AiReach
}
export interface AiEngineStructuredRequest<TSchema> extends AiEngineTextRequest {
  readonly schema: TSchema
}
export interface AiEngineStreamRequest extends AiEngineTextRequest {
  readonly onText: (textSoFar: string) => void
}
export interface AiEngineTranslateRequest {
  readonly texts: readonly string[]
  readonly from: string
  readonly to: string
  readonly context: string | null
  readonly reach: AiReach
}
export interface AiEngineChatTurn {
  readonly role: AiChatTurn['role']
  readonly text: string
  /** Kit image ids, opaque here: the engine that takes photos resolves them. Empty on a turn without photos. */
  readonly images: readonly string[]
}
/** What the person agreed to for the hub's two destinations of a chat; `null` where they did not, or where none may serve it. */
export interface AiChatAgreed {
  readonly text: AiChatGrant | null
  readonly images: AiChatGrant | null
}
/** The hub's models that were picked, by what the request that is SENT carries; `null` where it is the hub's own. */
export interface AiChatModels {
  /** For a request without photos. */
  readonly text: string | null
  /** For one with a photo in any turn. */
  readonly images: string | null
}
export interface AiEngineChatRequest {
  readonly instructions: string | null
  /** Oldest first, already fitted to the limits of the status; the last one is the person's. */
  readonly turns: readonly AiEngineChatTurn[]
  readonly languages: readonly string[]
  /** Already reduced to the engine's limit. */
  readonly maxOutputChars: number
  readonly reach: AiReach
  /** `null` for an engine on the device: nothing leaves it. */
  readonly agreed: AiChatAgreed | null
  /** The one that holds is known only here: the photos of a long conversation may have been left out. */
  readonly models: AiChatModels
  /** For the hub, untouched. */
  readonly ext: AiJsonObject | null
  /** `null`: the app does not want the lines nobody here knows. */
  readonly onLine: ((line: AiChatLine) => void) | null
  readonly onText: (textSoFar: string) => void
  /**
   * The model is at work on this answer and has no new text to show. It keeps the run from being given up, so it is
   * never called for a mere sign of life. An engine that cannot tell the two apart never calls it.
   */
  readonly onHeard: () => void
}
/** The answer to a chat. */
export interface AiEngineChatResult extends AiTextResult {
  /** Where the text really went, when the engine has more than one place for a chat. Absent: the reach of its status. */
  readonly reach?: AiReach
  /** The app's `ext` was in the request. Absent: it was not. */
  readonly extSent?: boolean
  /** The hub's model that answered, when the hub names it. */
  readonly model?: AiHubModelName
}

export interface AiEngineDone<T> {
  readonly status: 'done'
  readonly value: T
}
export type AiEngineOutcome<T> = AiEngineDone<T> | AiFailure

export interface AiEngineRun<T> {
  readonly result: Promise<AiEngineOutcome<T>>
  cancel(): void
}

export interface AiModelRuns<TSchema> {
  generate(request: AiEngineTextRequest): AiEngineRun<AiTextResult>
  structured(request: AiEngineStructuredRequest<TSchema>): AiEngineRun<AiValueResult>
  stream(request: AiEngineStreamRequest): AiEngineRun<AiTextResult>
}
export interface AiTranslatorRuns {
  translate(request: AiEngineTranslateRequest): AiEngineRun<AiTranslateResult>
}
/**
 * An engine that counts better than characters answers `too-long` BEFORE it writes anything: the runner then asks
 * the same engine again without the oldest exchange (`kit-ai-chat.ts`).
 */
export interface AiChatRuns {
  /** `false`: this engine never takes photos, whatever its status. `true`: its ready status says how many. */
  readonly takesImages: boolean
  chat(request: AiEngineChatRequest): AiEngineRun<AiEngineChatResult>
}

interface AiEngineRuns<TSchema> {
  readonly id: AiEngineId
  /** `null`: this engine does not serve `generate`. */
  readonly model: AiModelRuns<TSchema> | null
  /** `null`: this engine does not serve `translate`. */
  readonly translator: AiTranslatorRuns | null
  /** `null`: this engine does not serve `chat`. */
  readonly chat: AiChatRuns | null
}
export interface AiDeviceEngine<TSchema> extends AiEngineRuns<TSchema> {
  readonly place: 'device'
  status(): AiDeviceEngineStatus
}
export interface AiHubEngine<TSchema> extends AiEngineRuns<TSchema> {
  readonly place: 'hub'
  status(): AiHubEngineStatus
}
export type AiEngine<TSchema> = AiDeviceEngine<TSchema> | AiHubEngine<TSchema>

/** What an engine serves by its nature, before its status is read. `chat-images`: a chat with photos in it. */
export type AiEngineTask = AiTask | 'chat-images'

/** One engine as the pure choice sees it. */
interface AiEngineSnapshotHead {
  readonly id: AiEngineId
  readonly tasks: readonly AiEngineTask[]
}
export interface AiDeviceEngineSnapshot extends AiEngineSnapshotHead {
  readonly place: 'device'
  readonly status: AiDeviceEngineStatus
}
export interface AiHubEngineSnapshot extends AiEngineSnapshotHead {
  readonly place: 'hub'
  readonly status: AiHubEngineStatus
}
export type AiEngineSnapshot = AiDeviceEngineSnapshot | AiHubEngineSnapshot

/** What the choice is told about an engine whose status has never been readable: it is not there. */
const FAILED: AiEngineUnavailable = { state: 'unavailable', reason: 'not-supported' }

const isLanguageState = (value: unknown): boolean => value === 'ready' || value === 'missing' || value === 'preparing'

function wellFormedLanguages(languages: unknown): boolean {
  if (languages === null) return true
  return Array.isArray(languages) && languages.every((language) => typeof field(language, 'tag') === 'string' && isLanguageState(field(language, 'state')))
}

function wellFormedCapabilities(capabilities: unknown): boolean {
  const structured = field(capabilities, 'structured')
  return (
    (structured === 'constrained' || structured === 'validated') &&
    typeof field(capabilities, 'incremental') === 'boolean' &&
    typeof field(capabilities, 'offline') === 'boolean' &&
    isImageAbility(field(capabilities, 'images'))
  )
}

function wellFormedDestination(destination: unknown, images: boolean): boolean {
  const reach = field(destination, 'reach')
  const provider = field(destination, 'provider')
  if (provider !== null && typeof provider !== 'string') return false
  return typeof field(destination, 'destinationId') === 'string' && isAiReach(reach) && reach !== 'device' && field(destination, 'images') === images
}

/** What a chat may be and where it goes: the hub's own default, or one of its models. */
function wellFormedOffer(offer: unknown): boolean {
  const images = field(offer, 'images')
  const ability = field(images, 'ability')
  return (
    (parseAiLimits(field(offer, 'limits'))?.maxOutputChars ?? 0) >= 1 &&
    wellFormedDestination(field(offer, 'text'), false) &&
    (images === null ||
      (wellFormedDestination(field(images, 'destination'), true) && ability !== null && isImageAbility(ability) && typeof field(images, 'maxTotalBytes') === 'number'))
  )
}

function wellFormedHubChat(chat: unknown): boolean {
  if (chat === null) return true
  const models = field(chat, 'models')
  return (
    wellFormedOffer(chat) &&
    typeof field(chat, 'maxTurns') === 'number' &&
    typeof field(chat, 'takesExt') === 'boolean' &&
    Array.isArray(models) &&
    models.every((model) => typeof field(model, 'id') === 'string' && typeof field(model, 'label') === 'string' && Array.isArray(field(model, 'abilities')) && Array.isArray(field(model, 'features')) && wellFormedOffer(model))
  )
}

/** Whether a status is one the choice and the runner can rely on, for an engine of that place. */
function wellFormedStatus(place: AiEnginePlace, status: unknown): boolean {
  const state = field(status, 'state')
  if (state === 'unknown') return true
  if (state === 'preparing') return place === 'device'
  if (state === 'not-in-use') return place === 'hub'
  if (state === 'unavailable') return isAiUnavailableReason(field(status, 'reason'))
  if (state !== 'ready') return false
  const reach = field(status, 'reach')
  return (
    isAiReach(reach) &&
    (reach === 'device') === (place === 'device') &&
    // An engine that gives no output at all is not ready: a limit below one character is a broken status.
    (parseAiLimits(field(status, 'limits'))?.maxOutputChars ?? 0) >= 1 &&
    wellFormedCapabilities(field(status, 'capabilities')) &&
    wellFormedLanguages(field(status, 'languages')) &&
    typeof field(status, 'oneRunAtATime') === 'boolean' &&
    (place === 'device' || wellFormedHubChat(field(status, 'chat')))
  )
}

/**
 * The status of an engine, or `null` when reading it FAILED: `status()` threw, or answered something that is not
 * a status. That is a broken engine, not one that "does not know yet" — only the engine itself may say `unknown`.
 */
function read<TStatus>(place: AiEnginePlace, status: () => TStatus): TStatus | null {
  try {
    const answered = status()
    return wellFormedStatus(place, answered) ? answered : null
  } catch {
    return null
  }
}

export interface AiEngineReading {
  readonly snapshot: AiEngineSnapshot
  /** Its status could not be read. What the snapshot says then depends on the engine's past: see the reader. */
  readonly failed: boolean
}

/**
 * Reads engines, and remembers which of them has EVER given a well-formed status since the shell started. One for
 * the whole shell. What a failed read means depends on that:
 * - never answered: `unavailable: not-supported`. Such an engine cannot have run anything, and it must not hide a
 *   hub that is ready;
 * - answered before: `unknown`. It may have just refused a text, and `unknown` stops the automatic walk, so the
 *   retry of that text is not handed to the hub because one read failed. The next good read is taken as it is.
 */
export interface AiEngineReader {
  read<TSchema>(engine: AiEngine<TSchema>): AiEngineReading
}

const NOT_KNOWN: AiEngineUnknown = { state: 'unknown' }

export function createAiEngineReader(): AiEngineReader {
  let answered: readonly AiEngineId[] = []
  const settle = <TStatus>(id: AiEngineId, status: TStatus | null): TStatus | AiEngineUnavailable | AiEngineUnknown => {
    if (status === null) return answered.includes(id) ? NOT_KNOWN : FAILED
    if (!answered.includes(id)) answered = [...answered, id]
    return status
  }
  return {
    read(engine) {
      const tasks: readonly AiEngineTask[] = [
        ...(engine.model === null ? [] : ['generate' as const]),
        ...(engine.translator === null ? [] : ['translate' as const]),
        ...(engine.chat === null ? [] : ['chat' as const]),
        ...(engine.chat?.takesImages === true ? ['chat-images' as const] : []),
      ]
      if (engine.place === 'device') {
        const status = read('device', () => engine.status())
        return { snapshot: { id: engine.id, place: 'device', tasks, status: settle(engine.id, status) }, failed: status === null }
      }
      const status = read('hub', () => engine.status())
      return { snapshot: { id: engine.id, place: 'hub', tasks, status: settle(engine.id, status) }, failed: status === null }
    },
  }
}
