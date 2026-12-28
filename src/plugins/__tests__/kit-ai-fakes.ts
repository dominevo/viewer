/** Test doubles shared by the AI specs: engines a spec drives by hand, a consent store, a log. */
import type { AiHubCandidate,
  AiChatRuns,
  AiDeviceEngine,
  AiDeviceEngineStatus,
  AiEngineChatRequest,
  AiEngineChatResult,
  AiEngineId,
  AiEngineLanguage,
  AiEngineOutcome,
  AiEngineReady,
  AiEngineRun,
  AiEngineStreamRequest,
  AiEngineStructuredRequest,
  AiEngineTextRequest,
  AiEngineTranslateRequest,
  AiHubEngine,
  AiHubEngineStatus,
  AiHubReach,
  AiHubReady,
  AiHubChat,
} from '../kit-ai-engine.js'
import type { AiConsentRecord, AiConsentStore } from '../kit-ai-consent.js'
import type { AiChatConsentPort } from '../kit-ai-chat.js'
import type { AiChatAccepted, AiConsentItem } from '../kit-ai-consent-items.js'
import type { AiLogData, AiLogSink } from '../kit-ai-log.js'
import type { AiCapabilities, AiImageAbility, AiLimits, AiTextResult, AiTranslateResult, AiValueResult } from '../kit-ai-types.js'

/** The schema type of the specs. The real one is not published yet; the runner takes any. */
export interface FakeSchema {
  readonly accepts: 'object' | 'nothing'
}

export const LIMITS: AiLimits = { contextTokens: 4096, maxInputChars: 100, maxOutputChars: 50, maxBatch: 3 }
export const CAPABILITIES: AiCapabilities = { structured: 'validated', incremental: true, offline: true, images: null }
/** The ability of an engine that takes photos. */
export const EYES: AiImageAbility = { maxPerRun: 2, maxBytes: 1000 }

export const languages = (...tags: readonly string[]): readonly AiEngineLanguage[] => tags.map((tag) => ({ tag, state: 'ready' }))

export function deviceReady(over: Partial<AiEngineReady<'device'>> = {}): AiEngineReady<'device'> {
  return { state: 'ready', reach: 'device', limits: LIMITS, capabilities: CAPABILITIES, languages: languages('de', 'it', 'en'), oneRunAtATime: true, ...over }
}

/** Where the fake hub sends a chat, and a chat with photos: two models, so an agreement to one is not the other's. */
export const TEXT_GRANT: AiConsentItem = { kind: 'home', images: false }
export const PHOTO_GRANT: AiConsentItem = { kind: 'home', images: true }
/** What a request to a model at home says was agreed to: it has no pair. */
export const HOME_ACCEPTED: AiChatAccepted = { reach: 'hub-local', marks: [] }

/** Two models at home, as the hub offers them. */
export const TEXT_DESTINATION: AiHubCandidate = { destinationId: 'model-t', reach: 'hub-local', provider: 'Local', usesYourData: false, owner: 'house', resting: false, restingUntil: null }
export const PHOTO_DESTINATION: AiHubCandidate = { ...TEXT_DESTINATION, destinationId: 'model-p' }

/** A shell where nobody answers a question asked in the middle of a chat. */
export const NO_CHAT_CONSENT: AiChatConsentPort = {
  ask: () => ({ answer: Promise.resolve('declined'), withdraw: () => undefined }),
  askHome: () => ({ answer: Promise.resolve('not-asked'), withdraw: () => undefined }),
  granted: () => [], place: () => undefined,
}

/** The offer of a hub that chats, and looks at photos. */
export function hubChat(over: Partial<AiHubChat> = {}): AiHubChat {
  return { limits: LIMITS, maxTurns: 40, text: [TEXT_DESTINATION], images: { destination: PHOTO_DESTINATION, ability: EYES, maxTotalBytes: 1500 }, models: [], takesExt: false, ...over }
}

/** A hub that says nothing of chat, unless told. */
export function hubReady(reach: AiHubReach = 'hub-local', over: Partial<AiHubReady> = {}): AiHubReady {
  return { state: 'ready', reach, limits: LIMITS, capabilities: { ...CAPABILITIES, offline: false }, languages: null, oneRunAtATime: false, chat: null, ...over }
}

const always = <T>(_value: unknown): _value is T => true

/**
 * A value handed over as a type it does not have, the way an engine of another version or an app the shell did not
 * build hands one over. The guard lies on purpose: that is what the runner must survive.
 */
export function pretend<T>(value: unknown): T {
  if (always<T>(value)) return value
  throw new Error('unreachable')
}

/** One run a fake engine was asked for. The spec ends it. */
export interface FakeRun<TRequest, TResult> {
  readonly request: TRequest
  finish(outcome: AiEngineOutcome<TResult>): void
  /** The engine's promise rejects, as a broken engine's would. */
  reject(): void
  /** How many times the runner told the engine to stop. */
  cancels(): number
}

interface FakeRuns<TRequest, TResult> {
  readonly started: FakeRun<TRequest, TResult>[]
  start(request: TRequest): AiEngineRun<TResult>
}

function fakeRuns<TRequest, TResult>(cancelThrows: boolean): FakeRuns<TRequest, TResult> {
  const started: FakeRun<TRequest, TResult>[] = []
  return {
    started,
    start(request) {
      let cancels = 0
      let finish: (outcome: AiEngineOutcome<TResult>) => void = () => undefined
      let reject: () => void = () => undefined
      const result = new Promise<AiEngineOutcome<TResult>>((resolve, fail) => {
        finish = resolve
        reject = () => fail(new Error('engine broke'))
      })
      started.push({ request, finish, reject, cancels: () => cancels })
      return {
        result,
        cancel() {
          cancels += 1
          if (cancelThrows) throw new Error('cancel broke')
        },
      }
    },
  }
}

export interface FakeEngineRuns {
  readonly generate: FakeRun<AiEngineTextRequest, AiTextResult>[]
  readonly structured: FakeRun<AiEngineStructuredRequest<FakeSchema>, AiValueResult>[]
  readonly stream: FakeRun<AiEngineStreamRequest, AiTextResult>[]
  readonly translate: FakeRun<AiEngineTranslateRequest, AiTranslateResult>[]
  readonly chat: FakeRun<AiEngineChatRequest, AiEngineChatResult>[]
  /** Every run this engine was asked for, of any verb. */
  total(): number
}

interface FakeParts {
  readonly runs: FakeEngineRuns
  readonly chat: AiChatRuns | null
  readonly model: AiDeviceEngine<FakeSchema>['model']
  readonly translator: AiDeviceEngine<FakeSchema>['translator']
}

export interface FakeServes {
  readonly model?: boolean
  readonly translator?: boolean
  /** Off unless asked for. */
  readonly chat?: boolean
  /** With `chat`: this engine may take photos. */
  readonly takesImages?: boolean
  /** `launch` itself throws, before any run exists. */
  readonly throwsOnStart?: boolean
  /** The engine's `cancel` throws, and its run goes on. */
  readonly cancelThrows?: boolean
}

function fakeParts(serves: FakeServes): FakeParts {
  const cancelThrows = serves.cancelThrows === true
  const generate = fakeRuns<AiEngineTextRequest, AiTextResult>(cancelThrows)
  const structured = fakeRuns<AiEngineStructuredRequest<FakeSchema>, AiValueResult>(cancelThrows)
  const stream = fakeRuns<AiEngineStreamRequest, AiTextResult>(cancelThrows)
  const translate = fakeRuns<AiEngineTranslateRequest, AiTranslateResult>(cancelThrows)
  const chat = fakeRuns<AiEngineChatRequest, AiEngineChatResult>(cancelThrows)
  const guard = (): void => {
    if (serves.throwsOnStart === true) throw new Error('engine threw on start')
  }
  return {
    runs: {
      generate: generate.started,
      structured: structured.started,
      stream: stream.started,
      translate: translate.started,
      chat: chat.started,
      total: () => [generate, structured, stream, translate, chat].reduce((sum, verb) => sum + verb.started.length, 0),
    },
    chat: serves.chat === true ? { takesImages: serves.takesImages === true, answerHome: null, chat: (request) => (guard(), chat.start(request)) } : null,
    model:
      serves.model === false
        ? null
        : {
            generate: (request) => (guard(), generate.start(request)),
            structured: (request) => (guard(), structured.start(request)),
            stream: (request) => (guard(), stream.start(request)),
          },
    translator: serves.translator === false ? null : { translate: (request) => (guard(), translate.start(request)) },
  }
}

export interface FakeDeviceEngine {
  readonly engine: AiDeviceEngine<FakeSchema>
  readonly runs: FakeEngineRuns
  set(status: AiDeviceEngineStatus): void
  /** Reading the status throws. */
  breakStatus(on: boolean): void
}

export function fakeDeviceEngine(id: AiEngineId, status: AiDeviceEngineStatus, serves: FakeServes = {}): FakeDeviceEngine {
  let current = status
  let broken = false
  const parts = fakeParts(serves)
  return {
    engine: {
      id,
      place: 'device',
      model: parts.model,
      translator: parts.translator,
      chat: parts.chat,
      status: () => {
        if (broken) throw new Error('status broke')
        return current
      },
    },
    runs: parts.runs,
    set(next) {
      current = next
    },
    breakStatus(on) {
      broken = on
    },
  }
}

export interface FakeHubEngine {
  readonly engine: AiHubEngine<FakeSchema>
  readonly runs: FakeEngineRuns
  set(status: AiHubEngineStatus): void
}

export function fakeHubEngine(status: AiHubEngineStatus, serves: FakeServes = {}): FakeHubEngine {
  let current = status
  const parts = fakeParts(serves)
  return {
    engine: { id: 'hub', place: 'hub', model: parts.model, translator: parts.translator, chat: parts.chat, status: () => current },
    runs: parts.runs,
    set(next) {
      current = next
    },
  }
}

export interface LoggedAiLine {
  readonly message: string
  readonly data: AiLogData
}

export interface FakeAiLog {
  readonly lines: LoggedAiLine[]
  readonly sink: AiLogSink
}

export function fakeAiLog(): FakeAiLog {
  const lines: LoggedAiLine[] = []
  return { lines, sink: (message, data) => void lines.push({ message, data }) }
}

export interface FakeConsentStore {
  readonly store: AiConsentStore
  readonly writes: { readonly person: string; readonly record: AiConsentRecord }[]
  /** What a read answers for a person; a missing person reads as nothing stored. */
  put(person: string, value: unknown): void
  failReads(on: boolean): void
  failWrites(on: boolean): void
  /** Reads, or writes, that start from now on do not answer until `release`. */
  holdReads(on: boolean): void
  holdWrites(on: boolean): void
  /** Lets every held read and write go on, in the order they started. */
  release(): void
  reads(): number
  /** The records of these people are deleted. */
  forget(gone: (person: string) => boolean): void
  /** Writes that were started, whether or not they landed. */
  writeCalls(): number
}

export function fakeConsentStore(): FakeConsentStore {
  let values: Readonly<Record<string, unknown>> = {}
  let readsFail = false
  let writesFail = false
  let readsHeld = false
  let writesHeld = false
  let held: readonly (() => void)[] = []
  let reads = 0
  let writeCalls = 0
  let listeners: readonly ((gone: (person: string) => boolean) => void)[] = []
  const writes: { readonly person: string; readonly record: AiConsentRecord }[] = []
  const hold = (): Promise<void> =>
    new Promise<void>((resolve) => {
      held = [...held, resolve]
    })
  return {
    writes,
    holdReads(on) {
      readsHeld = on
    },
    holdWrites(on) {
      writesHeld = on
    },
    release() {
      const going = held
      held = []
      for (const go of going) go()
    },
    writeCalls: () => writeCalls,
    forget(gone) {
      for (const listener of listeners) listener(gone)
      values = Object.fromEntries(Object.entries(values).filter(([person]) => !gone(person)))
    },
    put(person, value) {
      values = { ...values, [person]: value }
    },
    failReads(on) {
      readsFail = on
    },
    failWrites(on) {
      writesFail = on
    },
    reads: () => reads,
    store: {
      onForgotten(listener) {
        listeners = [...listeners, listener]
      },
      async read(person) {
        reads += 1
        if (readsHeld) await hold()
        if (readsFail) throw new Error('storage read failed')
        return values[person] ?? null
      },
      async write(person, record) {
        writeCalls += 1
        if (writesHeld) await hold()
        if (writesFail) throw new Error('storage write failed')
        writes.push({ person, record })
        values = { ...values, [person]: record }
      },
    },
  }
}

export async function flush(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve()
}
