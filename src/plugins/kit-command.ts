/**
 * A command of an app (planning#1696): sent now or not at all, and its failure says which. The SDK already never holds a
 * command for later nor writes it twice (D1248); this gives it the caller's signal and deadline, and names the outcome.
 */
import { isCommandOutcomeUnknownError, isHubNotConnectedError, isMessageTooLargeError } from '@dominevo/sdk'

import { CapUnavailableError } from '../data/cap-query.js'

/**
 * `not-sent`: it did not reach the hub and never will. `refused`: the hub answered with an error. `unknown`: it left and
 * no answer says what happened.
 */
export type KitCommandFailure = 'not-sent' | 'refused' | 'unknown'

/** The error of `useCapClient().mutate`: the one thrown, with `failure` and the hub's `code`, which means something only when `failure` is `refused`. */
export type KitCommandError = Error & { readonly failure: KitCommandFailure; readonly code?: string }

export interface KitCommandOptions {
  /** Aborting before the command left takes it back; after, the caller only stops waiting. */
  readonly signal?: AbortSignal
  /** The same, after this long. */
  readonly deadlineMs?: number
}

const NOT_CONNECTED = 'not connected'

/** The code of the hub's own answer, `null` when the hub did not answer. */
function hubCode(error: unknown): string | null {
  const data: unknown = typeof error === 'object' && error !== null ? Reflect.get(error, 'data') : null
  const code: unknown = typeof data === 'object' && data !== null ? Reflect.get(data, 'code') : null
  return typeof code === 'string' ? code : null
}

function failureOf(error: unknown): KitCommandFailure {
  if (error instanceof CapUnavailableError || isHubNotConnectedError(error)) return 'not-sent'
  if (isCommandOutcomeUnknownError(error)) return 'unknown'
  // Refused for its size: it did not run.
  if (isMessageTooLargeError(error) || hubCode(error) !== null) return 'refused'
  // Nothing says it did not leave.
  return 'unknown'
}

/** The thrown error itself, so that what a caller read on it before is still there. */
function named(thrown: unknown, failure: KitCommandFailure): KitCommandError {
  const error = thrown instanceof Error ? thrown : new Error(String(thrown))
  const code = hubCode(error)
  return Object.assign(error, { failure, ...(code !== null ? { code } : {}) })
}

/** The signal `send` gets fires at the caller's abort or at the deadline. `send` is not called for one already aborted. */
export async function sendCommand(send: (signal: AbortSignal | undefined) => Promise<unknown>, options: KitCommandOptions = {}): Promise<unknown> {
  const { signal, deadlineMs } = options
  if (signal?.aborted === true) throw named(new Error('cancelled before it was sent'), 'not-sent')
  const stop = signal === undefined && deadlineMs === undefined ? null : new AbortController()
  const abort = (): void => stop?.abort()
  signal?.addEventListener('abort', abort)
  const timer = deadlineMs === undefined ? undefined : setTimeout(abort, deadlineMs)
  try {
    return await send(stop?.signal)
  } catch (error) {
    throw named(error, failureOf(error))
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

/** There is no hub client to send with. */
export function notConnected(): KitCommandError {
  return named(new Error(NOT_CONNECTED), 'not-sent')
}
