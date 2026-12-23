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
 */
import type {
  AiCapabilities,
  AiFailure,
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
export type AiHubEngineStatus = AiEngineReady<AiHubReach> | AiEngineUnavailable | AiEngineUnknown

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

interface AiEngineRuns<TSchema> {
  readonly id: AiEngineId
  /** `null`: this engine does not serve `generate`. */
  readonly model: AiModelRuns<TSchema> | null
  /** `null`: this engine does not serve `translate`. */
  readonly translator: AiTranslatorRuns | null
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

/** One engine as the pure choice sees it. */
interface AiEngineSnapshotHead {
  readonly id: AiEngineId
  readonly tasks: readonly AiTask[]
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

const UNKNOWN: AiEngineUnknown = { state: 'unknown' }

/** A status read that throws has not answered. */
function read<TStatus>(status: () => TStatus): TStatus | AiEngineUnknown {
  try {
    return status()
  } catch {
    return UNKNOWN
  }
}

export function snapshotAiEngine<TSchema>(engine: AiEngine<TSchema>): AiEngineSnapshot {
  const tasks: readonly AiTask[] = [...(engine.model === null ? [] : ['generate' as const]), ...(engine.translator === null ? [] : ['translate' as const])]
  if (engine.place === 'device') return { id: engine.id, place: 'device', tasks, status: read(() => engine.status()) }
  return { id: engine.id, place: 'hub', tasks, status: read(() => engine.status()) }
}
