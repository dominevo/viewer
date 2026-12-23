/**
 * kit-ai-log — what the shell says about an AI run, for a reader who has only the logs (planning#1520).
 *
 * One line per run, at its end, and one per consent answer. A line carries the verb, the engine, the reach, the
 * outcome, the duration and LENGTHS. No prompt, no input and no output ever enters this module: its facts have no
 * field that could hold one, and language tags are left out because the caller writes them.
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

/** `done`, or the status of the failure. */
export type AiRunLogOutcome = 'done' | AiFailure['status']

export interface AiRunLogFacts {
  readonly verb: AiVerb
  /** `null`: the run ended before an engine was fixed. */
  readonly engine: AiEngineId | null
  readonly reach: AiReach | null
  readonly outcome: AiRunLogOutcome
  /** Who refused, why unavailable, or why the shell itself ended the run. */
  readonly detail: string | null
  readonly durationMs: number
  readonly inputChars: number
  readonly outputChars: number
  /** Texts in a `translate`; 1 otherwise. */
  readonly batch: number
}

function pairs(data: AiLogData): string {
  return Object.entries(data)
    .filter(([, value]) => value !== null)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(' ')
}

export function aiRunLogLine(facts: AiRunLogFacts): AiLogLine {
  const data: AiLogData = {
    verb: facts.verb,
    engine: facts.engine,
    reach: facts.reach,
    outcome: facts.outcome,
    detail: facts.detail,
    ms: Math.round(facts.durationMs),
    inputChars: facts.inputChars,
    outputChars: facts.outputChars,
    batch: facts.batch,
  }
  return { message: `ai-run ${pairs(data)}`, data }
}

/** The part of a failure worth a word in the log. */
export function aiFailureDetail(failure: AiFailure): string | null {
  if (failure.status === 'refused') return failure.by
  if (failure.status === 'unavailable') return failure.reason
  if (failure.status === 'consent-needed') return failure.reach
  return null
}

export interface AiConsentLogFacts {
  readonly reach: AiReach
  /** `covered`: already agreed, nothing was asked. */
  readonly outcome: 'granted' | 'declined' | 'covered'
  /** Whether the answer reached the device's storage; `null` when nothing was written. */
  readonly stored: boolean | null
}

export function aiConsentLogLine(facts: AiConsentLogFacts): AiLogLine {
  const data: AiLogData = { reach: facts.reach, outcome: facts.outcome, stored: facts.stored }
  return { message: `ai-consent ${pairs(data)}`, data }
}
