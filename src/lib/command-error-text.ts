/**
 * What a person reads when a hub command got no answer.
 *
 * The sdk rejects such a command with one of two errors whose `message` is an
 * English line for a log. What they mean for the person is opposite: the first
 * did not happen and may be asked again, the second may have happened and must
 * be checked first. Every place that shows a command's error text goes through
 * here; any other error keeps the text that place chooses. A READ that failed the
 * same two ways changed nothing and is worded by `readErrorText` instead.
 */
import { isCommandOutcomeUnknownError, isHubNotConnectedError } from '@dominevo/sdk'

export type CommandErrorKey =
  | 'v2.commandError.notSent'
  | 'v2.commandError.outcomeUnknown'
  | 'v2.commandError.unreadable'

const UNKNOWN_SHORT_KEY = 'v2.commandError.outcomeUnknownShort'

/** What a read says when there is no connection. */
const READ_NOT_CONNECTED_KEY = 'v2.personalDevice.hubNoClient'

/** The hub answered a command with something this app cannot read: it ran, what it did is not known. `message` is for the log. */
export class CommandAnswerUnreadableError extends Error {
  constructor(detail: string) {
    super(detail)
    this.name = 'CommandAnswerUnreadableError'
  }
}

type Translate = (key: string) => string

/** The sentence's key, or `undefined` for an error that is neither of the two. */
export function commandErrorKey(error: unknown): CommandErrorKey | undefined {
  if (isHubNotConnectedError(error)) return 'v2.commandError.notSent'
  if (isCommandOutcomeUnknownError(error)) return 'v2.commandError.outcomeUnknown'
  if (error instanceof CommandAnswerUnreadableError) return 'v2.commandError.unreadable'
  return undefined
}

/** The command may have run: what is on screen has to be read again. */
export function isCommandOutcomeUnknown(error: unknown): boolean {
  const key = commandErrorKey(error)
  return key !== undefined && key !== 'v2.commandError.notSent'
}

/** The translated sentence for the two errors, `otherwise` for every other one. */
export function commandErrorText(t: Translate, error: unknown, otherwise: string): string {
  const key = commandErrorKey(error)
  return key === undefined ? otherwise : t(key)
}

/** Two or three words for a one-line label, where the sentence would be cut before its meaning. */
export function commandErrorShortText(t: Translate, error: unknown, otherwise: string): string {
  if (isCommandOutcomeUnknown(error)) return t(UNKNOWN_SHORT_KEY)
  return isHubNotConnectedError(error) ? t('v2.commandError.notSentShort') : otherwise
}

/** The title over the sentence: "Could not …" is false of a command that may have run, so that one gets a neutral title. */
export function commandErrorTitle(t: Translate, error: unknown, otherwise: string): string {
  return isCommandOutcomeUnknown(error) ? t(UNKNOWN_SHORT_KEY) : otherwise
}

/** The key for a READ that found no connection, or `undefined` for any other failure. */
export function readErrorKey(error: unknown): typeof READ_NOT_CONNECTED_KEY | undefined {
  return isHubNotConnectedError(error) || isCommandOutcomeUnknownError(error) ? READ_NOT_CONNECTED_KEY : undefined
}

/** What a failed READ says, also one that travels as a mutation: nothing was asked of the hub that could have run. */
export function readErrorText(t: Translate, error: unknown, otherwise: string): string {
  const key = readErrorKey(error)
  return key === undefined ? otherwise : t(key)
}

/** `commandErrorText` for a caller that rethrows and shows the message later: any other error comes back as it is. */
export function commandErrorForPerson(t: Translate, error: Error): Error {
  const key = commandErrorKey(error)
  return key === undefined ? error : new Error(t(key), { cause: error })
}
