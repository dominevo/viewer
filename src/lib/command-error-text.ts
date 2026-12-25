/**
 * What a person reads when a hub command got no answer.
 *
 * The sdk rejects such a command with one of two errors whose `message` is an
 * English line for a log. What they mean for the person is opposite: the first
 * did not happen and may be asked again, the second may have happened and must
 * be checked first. Every place that shows a command's error text goes through
 * here; any other error keeps the text that place chooses.
 */
import { isCommandOutcomeUnknownError, isHubNotConnectedError } from '@dominevo/sdk'

export type CommandErrorKey = 'v2.commandError.notSent' | 'v2.commandError.outcomeUnknown'

type Translate = (key: string) => string

/** The sentence's key, or `undefined` for an error that is neither of the two. */
export function commandErrorKey(error: unknown): CommandErrorKey | undefined {
  if (isHubNotConnectedError(error)) return 'v2.commandError.notSent'
  if (isCommandOutcomeUnknownError(error)) return 'v2.commandError.outcomeUnknown'
  return undefined
}

/** The translated sentence for the two errors, `otherwise` for every other one. */
export function commandErrorText(t: Translate, error: unknown, otherwise: string): string {
  const key = commandErrorKey(error)
  return key === undefined ? otherwise : t(key)
}

/** The same for a caller that rethrows and shows the message later: any other error comes back as it is. */
export function commandErrorForPerson(t: Translate, error: Error): Error {
  const key = commandErrorKey(error)
  return key === undefined ? error : new Error(t(key), { cause: error })
}
