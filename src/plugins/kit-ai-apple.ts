/**
 * kit-ai-apple — the two device engines of an Apple device: the system language model and the system translation
 * engine (planning#1520). Neither is registered anywhere yet; nothing here is exported from the kit.
 *
 * - Without the module (Android, web, an older binary), without the function a verb needs, or with a module of
 *   another protocol version, an engine answers `unavailable: not-supported` and a run answers the same. Nothing
 *   throws.
 * - `status()` is the cell of `kit-ai-apple-status.ts`: written only by a read of the system, never by a run.
 * - A run's promise never rejects and settles when the native call does, also after a cancel: the runner keeps a
 *   one-at-a-time engine taken until then.
 * - Every answer is parsed by `kit-ai-apple-wire.ts`. A failure is one code word of the module.
 * - The schema of `structured` crosses the bridge as JSON text of a standard JSON Schema: what the shell calls a
 *   schema is first turned into that document (`document`, from the hub seam), and one that has no document is an
 *   `error` with nothing sent. The native side maps it onto the system's guided generation and REFUSES a construct
 *   it cannot map; it never drops one.
 */
import { optionalModule } from '../device-cert/optional-module.js'
import type { DominevoAppleAiNative, DominevoAppleAiSubscription } from '../../modules/dominevo-apple-ai/src/index.js'
import type {
  AiChatRuns,
  AiDeviceEngine,
  AiDeviceEngineStatus,
  AiEngineId,
  AiEngineOutcome,
  AiEngineRun,
  AiEngineTextRequest,
  AiModelRuns,
  AiTranslatorRuns,
} from './kit-ai-engine.js'
import { createAppleStatusCell, type AppleStatusCell } from './kit-ai-apple-status.js'
import {
  APPLE_AI_PROTOCOL,
  cutAppleText,
  parseAppleFailure,
  parseAppleModelStatus,
  parseAppleRunText,
  parseAppleText,
  parseAppleTranslations,
  parseAppleTranslatorStatus,
  parseAppleValue,
  type AppleNativeReason,
  type AppleParsed,
} from './kit-ai-apple-wire.js'
import type { AiSchemaDocument, AiSchemaFit } from './kit-ai-hub.js'
import { aiLogWriter, type AiLogLine, type AiLogSink } from './kit-ai-log.js'
import type { AiFailure, AiLimits, AiValueResult } from './kit-ai-types.js'

/**
 * The one line these engines write: a run the app was told `error` for, with the module's reason. Both words are
 * of closed lists (an engine id, an `AppleNativeReason`); nothing of the request or the answer can reach it.
 */
function appleRunLogLine(engine: AiEngineId, reason: AppleNativeReason): AiLogLine {
  // i18n-ok: a diagnostic log line, never shown to a person
  return { message: `ai-apple-run engine=${engine} reason=${reason}`, data: { engine, reason } }
}

/** What the owner of an engine does besides running it. */
export interface AppleAiEngineControls {
  /** Asks the system for the status again. Never rejects. */
  refresh(): Promise<void>
  /** Called after `status()` changed. Returns the way to stop. */
  subscribe(listener: () => void): () => void
  /** Stops listening to the system. The engine keeps answering its last status. */
  dispose(): void
}
export type AppleAiEngine<TSchema> = AiDeviceEngine<TSchema> & AppleAiEngineControls

const ERROR: AiFailure = { status: 'error' }
const ABSENT: AiFailure = { status: 'unavailable', reason: 'not-supported' }

const settled = <T>(outcome: AiEngineOutcome<T>): AiEngineRun<T> => ({ result: Promise.resolve(outcome), cancel: () => undefined })

let runs = 0
/** Unique in this process, also across two engines and a reload that kept the native side alive. */
function nextRunId(): string {
  runs += 1
  return `${Date.now().toString(36)}-${runs.toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** The module when it speaks the protocol this adapter reads; otherwise there is no module. */
function usable(native: DominevoAppleAiNative | null): DominevoAppleAiNative | null {
  return native !== null && native.protocolVersion === APPLE_AI_PROTOCOL ? native : null
}

function listen(native: DominevoAppleAiNative | null, event: string, listener: (body: unknown) => void): DominevoAppleAiSubscription | null {
  if (typeof native?.addListener !== 'function') return null
  try {
    return native.addListener(event, listener)
  } catch {
    return null
  }
}

const limitsOf = (status: AiDeviceEngineStatus): AiLimits | null => (status.state === 'ready' ? status.limits : null)

interface Started {
  readonly runId: string
  readonly answer: Promise<unknown>
}

interface EngineCore {
  readonly cell: AppleStatusCell
  readonly controls: AppleAiEngineControls
  /** One run: the native call, its answer parsed, the cancel sent at most once. */
  run<T>(start: (runId: string) => Promise<unknown>, parse: (wire: unknown) => AppleParsed<T>, onStart?: (runId: string) => void, onEnd?: (runId: string) => void): AiEngineRun<T>
  /** A listener the engine drops on `dispose`. */
  hold(subscription: DominevoAppleAiSubscription | null): void
}

function createCore(native: DominevoAppleAiNative | null, cell: AppleStatusCell, id: AiEngineId, log: AiLogSink | null): EngineCore {
  const write = log === null ? null : aiLogWriter(log)
  const held: DominevoAppleAiSubscription[] = []
  const hold = (subscription: DominevoAppleAiSubscription | null): void => {
    if (subscription !== null) held.push(subscription)
  }
  // The system's availability moved, or the app came back from the settings: read again.
  hold(listen(native, 'onStatusMayHaveChanged', () => void cell.refresh()))
  void cell.refresh()

  const begin = (start: (runId: string) => Promise<unknown>, onStart?: (runId: string) => void, onEnd?: (runId: string) => void): Started | null => {
    const runId = nextRunId()
    try {
      onStart?.(runId)
      // `Promise.resolve`: a native function of another build may answer something that is not a promise.
      return { runId, answer: Promise.resolve(start(runId)) }
    } catch {
      onEnd?.(runId)
      return null
    }
  }

  return {
    cell,
    hold,
    controls: {
      refresh: () => cell.refresh(),
      subscribe: (listener) => cell.subscribe(listener),
      dispose() {
        for (const subscription of held.splice(0)) {
          try {
            subscription.remove()
          } catch {
            // Already gone.
          }
        }
      },
    },
    run<T>(start: (runId: string) => Promise<unknown>, parse: (wire: unknown) => AppleParsed<T>, onStart?: (runId: string) => void, onEnd?: (runId: string) => void): AiEngineRun<T> {
      // The limits the run started with: a `too-long` answers these, also when the status moves meanwhile.
      const limits = limitsOf(cell.current())
      const started = begin(start, onStart, onEnd)
      if (started === null) return settled<T>(ERROR)
      const { runId, answer } = started
      let over = false
      let cancelSent = false
      const finish = (wire: unknown): AiEngineOutcome<T> => {
        const parsed = parse(wire)
        if ('done' in parsed) return parsed.done
        const { failure, rereadStatus, nativeReason } = parseAppleFailure(parsed.failed, limits)
        if (rereadStatus) void cell.refresh()
        // The app's outcome stays `error`; only the log learns why.
        if (nativeReason !== null) write?.(appleRunLogLine(id, nativeReason))
        return failure
      }
      const end = (): void => {
        over = true
        onEnd?.(runId)
      }
      const result = answer.then(
        (wire): AiEngineOutcome<T> => {
          end()
          try {
            return finish(wire)
          } catch {
            return ERROR
          }
        },
        (): AiEngineOutcome<T> => {
          // The rejection's text is not read: it may quote the prompt.
          end()
          return ERROR
        },
      )
      return {
        result,
        cancel() {
          if (over || cancelSent) return
          cancelSent = true
          if (typeof native?.cancelRun !== 'function') return
          try {
            void Promise.resolve(native.cancelRun(runId)).catch(() => undefined)
          } catch {
            // The run still settles through its own call.
          }
        },
      }
    },
  }
}

/** The schema as JSON text of one object, or `null` when it cannot cross the bridge. */
function schemaJson(schema: unknown): string | null {
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) return null
  try {
    const json: unknown = JSON.stringify(schema)
    return typeof json === 'string' ? json : null
  } catch {
    return null
  }
}

const validHead = (request: Pick<AiEngineTextRequest, 'instructions' | 'maxOutputChars'>): boolean =>
  (request.instructions === null || typeof request.instructions === 'string') && Number.isSafeInteger(request.maxOutputChars) && request.maxOutputChars > 0
const validText = (request: AiEngineTextRequest): boolean => typeof request.prompt === 'string' && validHead(request)

/** The text so far of the runs that asked for it. */
interface TextListeners {
  /** Never longer than the answer may be: the native side cuts, and so does this one. */
  listen(runId: string, max: number, onText: (textSoFar: string) => void): void
  /** Nothing is delivered after the run ended. */
  forget(runId: string): void
}

/** The one listener of `onRunText`, for every verb of the model. */
function textListeners(native: DominevoAppleAiNative, core: EngineCore): TextListeners {
  const streams = new Map<string, (text: string) => void>()
  core.hold(
    listen(native, 'onRunText', (body) => {
      const event = parseAppleRunText(body)
      if (event === null) return
      try {
        streams.get(event.runId)?.(event.text)
      } catch {
        // An app's listener that throws does not end the run.
      }
    }),
  )
  return {
    listen: (runId, max, onText) => void streams.set(runId, (text) => onText(cutAppleText(text, max))),
    forget: (runId) => void streams.delete(runId),
  }
}

function chatRuns(native: DominevoAppleAiNative, core: EngineCore, texts: TextListeners): AiChatRuns {
  return {
    // Photos in a conversation need the iOS 27 SDK (planning#1286).
    takesImages: false,
    answerHome: null,
    chat(request) {
      const runModel = native.runModel
      if (typeof runModel !== 'function') return settled(ABSENT)
      // The runner sends no photo here; one that came anyway is not left out in silence.
      if (!validHead(request) || request.turns.some((turn) => turn.images.length > 0)) return settled(ERROR)
      const max = request.maxOutputChars
      const turns = request.turns.map(({ role, text }) => ({ role, text }))
      return core.run(
        (runId) => runModel.call(native, runId, { verb: 'chat', turns, instructions: request.instructions, maxOutputChars: max }),
        (wire) => parseAppleText(wire, max),
        (runId) => texts.listen(runId, max, request.onText),
        texts.forget,
      )
    },
  }
}

function modelRuns<TSchema>(
  native: DominevoAppleAiNative,
  core: EngineCore,
  texts: TextListeners,
  document: AiSchemaDocument<TSchema> | null,
  fit: AiSchemaFit<TSchema> | null,
): AiModelRuns<TSchema> {
  /** The system counts a string's length its own way: the answer is brought to the schema's count (`fit`). */
  const fitted = (parsed: AppleParsed<AiValueResult>, schema: TSchema): AppleParsed<AiValueResult> => {
    if (fit === null || !('done' in parsed) || parsed.done.status !== 'done') return parsed
    return { done: { status: 'done', value: { value: fit(schema, parsed.done.value.value) } } }
  }
  const head = (request: AiEngineTextRequest) => ({ prompt: request.prompt, instructions: request.instructions, maxOutputChars: request.maxOutputChars })
  return {
    generate(request) {
      const runModel = native.runModel
      if (typeof runModel !== 'function') return settled(ABSENT)
      if (!validText(request)) return settled(ERROR)
      return core.run(
        (runId) => runModel.call(native, runId, { verb: 'generate', ...head(request) }),
        (wire) => parseAppleText(wire, request.maxOutputChars),
      )
    },
    stream(request) {
      const runModel = native.runModel
      if (typeof runModel !== 'function') return settled(ABSENT)
      if (!validText(request) || typeof request.onText !== 'function') return settled(ERROR)
      const max = request.maxOutputChars
      return core.run(
        (runId) => runModel.call(native, runId, { verb: 'stream', ...head(request) }),
        (wire) => parseAppleText(wire, max),
        (runId) => texts.listen(runId, max, request.onText),
        texts.forget,
      )
    },
    structured(request) {
      const runModel = native.runModel
      if (typeof runModel !== 'function') return settled(ABSENT)
      if (!validText(request)) return settled(ERROR)
      const json = schemaJson(document === null ? request.schema : document(request.schema))
      if (json === null) return settled(ERROR)
      return core.run(
        (runId) => runModel.call(native, runId, { verb: 'structured', ...head(request), schemaJson: json }),
        (wire) => fitted(parseAppleValue(wire, request.maxOutputChars), request.schema),
      )
    },
  }
}

function translatorRuns(native: DominevoAppleAiNative, core: EngineCore): AiTranslatorRuns {
  return {
    translate(request) {
      const translate = native.translate
      if (typeof translate !== 'function') return settled(ABSENT)
      const texts = request.texts
      if (!Array.isArray(texts) || !texts.every((text) => typeof text === 'string')) return settled(ERROR)
      if (typeof request.from !== 'string' || typeof request.to !== 'string' || request.from === '' || request.to === '') return settled(ERROR)
      // `context` is not sent: the system's translation engine takes none.
      return core.run(
        (runId) => translate.call(native, runId, { texts: [...texts], from: request.from, to: request.to }),
        (wire) => parseAppleTranslations(wire, texts.length),
      )
    },
  }
}

/**
 * The system language model. `native`: the module, or `null` where there is none. `log`: where the reason behind
 * a bare `error` is written (`appleRunLogLine`); the shell's own sink, or none. `document`: turns the shell's
 * schema into the JSON Schema the native side reads; without one the schema is sent as it is. `fit`: brings a
 * structured answer to the schema's own count of a string's length; without one the answer is handed on as it came.
 */
export function createAppleModelEngine<TSchema>(
  native: DominevoAppleAiNative | null,
  log: AiLogSink | null = null,
  document: AiSchemaDocument<TSchema> | null = null,
  fit: AiSchemaFit<TSchema> | null = null,
): AppleAiEngine<TSchema> {
  const module = usable(native)
  const read = module !== null && typeof module.modelStatus === 'function' ? module.modelStatus.bind(module) : null
  const cell = createAppleStatusCell(read === null ? null : () => read(), parseAppleModelStatus)
  const core = createCore(module, cell, 'device-model', log)
  const texts = module === null ? null : textListeners(module, core)
  return {
    id: 'device-model',
    place: 'device',
    model: module === null || texts === null ? null : modelRuns<TSchema>(module, core, texts, document, fit),
    translator: null,
    chat: module === null || texts === null ? null : chatRuns(module, core, texts),
    status: () => cell.current(),
    ...core.controls,
  }
}

/** The system translation engine, between languages already on the device. It never causes a download. */
export function createAppleTranslatorEngine<TSchema>(native: DominevoAppleAiNative | null, log: AiLogSink | null = null): AppleAiEngine<TSchema> {
  const module = usable(native)
  const read = module !== null && typeof module.translatorStatus === 'function' ? module.translatorStatus.bind(module) : null
  const cell = createAppleStatusCell(read === null ? null : () => read(), parseAppleTranslatorStatus)
  const core = createCore(module, cell, 'device-translator', log)
  return {
    id: 'device-translator',
    place: 'device',
    model: null,
    chat: null,
    translator: module === null ? null : translatorRuns(module, core),
    status: () => cell.current(),
    ...core.controls,
  }
}

/* eslint-disable @typescript-eslint/no-require-imports -- native-backed and may be absent from the binary */
const requireAppleAiNative = (): DominevoAppleAiNative | null | undefined => require('../../modules/dominevo-apple-ai/src/index').default
/* eslint-enable @typescript-eslint/no-require-imports */

/**
 * The module of this binary, or `null`: when the binary has none (the loader answers nothing) and when loading
 * throws. Never throws. `load` is a parameter for the specs.
 */
export const loadAppleAiNative = (load: () => DominevoAppleAiNative | null | undefined = requireAppleAiNative): DominevoAppleAiNative | null =>
  optionalModule(load) ?? null
