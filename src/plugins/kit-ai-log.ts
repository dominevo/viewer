/**
 * kit-ai-log — what the shell says about an AI run, for a reader who has only the logs (planning#1520).
 *
 * One line per run, at its end; one per consent answer and per read of the stored consent that failed; one when an
 * engine's status read starts or stops failing; one for a cancel the engine refused and for a result that arrived
 * after its run had ended. A line carries the verb, the engine, the reach, the outcome, the duration and LENGTHS.
 * No prompt, no input and no output ever enters this module: its facts have no field that could hold one, every
 * word in a line is one of the contract's own, and language tags are left out because the caller writes them.
 *
 * Every fact is in the message as `key=value` and again in the data object, as the speech log does.
 */
import type { AiEngineId } from './kit-ai-engine.js'
import type { AiFailure, AiReach, AiVerb } from './kit-ai-types.js'

export type AiLogData = Readonly<Record<string, string | number | boolean | null>>
export type AiLogSink = (message: string, data: AiLogData) => void

export interface AiLogLine {
  readonly message: string
  readonly data: AiLogData
}

/** Runs a listener the shell does not own. What it throws ends there: a broken sink never ends a run. */
export function quietly(run: () => void): void {
  try {
    run()
  } catch {
    // Nothing to tell: the one place that could be told is the sink that may have thrown.
  }
}

/** A writer that hands a line to the sink and survives it. */
export function aiLogWriter(sink: AiLogSink): (line: AiLogLine) => void {
  return (line) => quietly(() => sink(line.message, line.data))
}

/** `done`, or the status of the failure. */
export type AiRunLogOutcome = 'done' | AiFailure['status']

export interface AiRunLogFacts {
  readonly verb: AiVerb
  /** `null`: the run ended before an engine was fixed. */
  readonly engine: AiEngineId | null
  readonly reach: AiReach | null
  readonly outcome: AiRunLogOutcome
  /** Who refused, why unavailable, which reach lacks consent. */
  readonly detail: string | null
  readonly durationMs: number
  readonly inputChars: number
  readonly outputChars: number
  /** Texts in a `translate`; 1 otherwise. */
  readonly batch: number
  /** The size of a chat; `null` for every other verb, whose line then has no such words. */
  readonly chat: AiChatLogFacts | null
}

/** Counts only: no text of a turn and no image id. */
export interface AiChatLogFacts {
  /** Turns the app sent. */
  readonly turns: number
  /** Of these, the oldest ones the engine did not get. */
  readonly droppedTurns: number
  /** Photos in the whole conversation. */
  readonly images: number
}

function pairs(data: AiLogData): string {
  return Object.entries(data)
    .filter(([, value]) => value !== null)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(' ')
}

const line = (head: string, data: AiLogData): AiLogLine => ({ message: `${head} ${pairs(data)}`, data })

export function aiRunLogLine(facts: AiRunLogFacts): AiLogLine {
  return line('ai-run', {
    verb: facts.verb,
    engine: facts.engine,
    reach: facts.reach,
    outcome: facts.outcome,
    detail: facts.detail,
    ms: Math.round(facts.durationMs),
    inputChars: facts.inputChars,
    outputChars: facts.outputChars,
    batch: facts.batch,
    ...(facts.chat === null ? {} : { turns: facts.chat.turns, droppedTurns: facts.chat.droppedTurns, images: facts.chat.images }),
  })
}

/** The part of a failure worth a word in the log. Every one is a word of the contract (`kit-ai-parse.ts`). */
export function aiFailureDetail(failure: AiFailure): string | null {
  if (failure.status === 'refused') return failure.by
  if (failure.status === 'unavailable') return failure.reason
  if (failure.status === 'consent-needed') return failure.for === 'home' ? 'home' : failure.reach
  if (failure.status === 'limit-reached') return failure.reason ?? null
  return null
}

export type AiRunEvent = 'cancel-failed' | 'late-result-dropped' | 'engine-freed-unsettled'

/** The `detail` of a run the shell itself ended because it took too long. */
export const AI_RUN_TIMED_OUT = 'timed-out'

export interface AiRunEventFacts {
  readonly verb: AiVerb
  readonly engine: AiEngineId
  readonly reach: AiReach
  /**
   * `cancel-failed`: the engine's `cancel` threw. `late-result-dropped`: it answered after its run had ended.
   * `engine-freed-unsettled`: it was told to stop, did not settle within the bound, and was given to the next run.
   */
  readonly event: AiRunEvent
  /** For a dropped result, the word of what arrived (`kit-ai-parse.ts`, `outcomeWord`). */
  readonly late: string | null
}

export function aiRunEventLine(facts: AiRunEventFacts): AiLogLine {
  return line('ai-run-event', { verb: facts.verb, engine: facts.engine, reach: facts.reach, event: facts.event, late: facts.late })
}

export interface AiEngineLogFacts {
  readonly engine: AiEngineId
  /** `failed`: reading its status throws or answers nonsense. `answering`: it reads again. */
  readonly status: 'failed' | 'answering'
}

export function aiEngineLogLine(facts: AiEngineLogFacts): AiLogLine {
  return line('ai-engine', { engine: facts.engine, status: facts.status })
}

export interface AiConsentLogFacts {
  readonly reach: AiReach
  /** What of a chat was asked about; `null` for every other text, whose line then has no such word. */
  readonly chat: 'text' | 'photos' | null
  /**
   * `covered`: already agreed, nothing was asked. `joined-…`: another sheet was open; this request waited for its
   * answer and was not asked itself. `withdrawn`: whoever asked was gone before the sheet opened or before its
   * answer was recorded; nothing was granted. `not-keepable`: a photo of a conversation the app did not name; not asked.
   */
  readonly outcome: 'granted' | 'declined' | 'covered' | 'joined-granted' | 'joined-declined' | 'withdrawn' | 'not-keepable'
  /** Whether the answer reached the device's storage; `null` when nothing was to be written. */
  readonly stored: boolean | null
}

export function aiConsentLogLine(facts: AiConsentLogFacts): AiLogLine {
  return line('ai-consent', { reach: facts.reach, ...(facts.chat === null ? {} : { chat: facts.chat }), outcome: facts.outcome, stored: facts.stored })
}

/** `error`: the store threw or rejected. `timeout`: it had not answered within the bound. */
export type AiConsentStoreFault = 'error' | 'timeout'

export function aiConsentReadLogLine(outcome: 'failed' | 'recovered', cause: AiConsentStoreFault | null): AiLogLine {
  return line('ai-consent-read', { outcome, cause })
}

/** A grant that did not reach the device's storage. It holds for the session and is written again later. */
export function aiConsentSaveLogLine(cause: AiConsentStoreFault): AiLogLine {
  return line('ai-consent-save', { outcome: 'failed', cause })
}
