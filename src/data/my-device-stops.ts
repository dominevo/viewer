/**
 * my-device-stops — the person's own stop of one camera's notifications, as the hub answers it
 * (planning#1504): `notificationRules.listMyDeviceStops` and `setMyDeviceStop`.
 *
 * TEMPORARY BOUNDARY: the published `@dominevo/types` does not carry these two methods yet, so they are called by
 * path and their answers are read by the schemas below. The first `@dominevo/types` release that has
 * them removes this file's schemas and paths, for the typed `capQuery` / `capMutateOrThrow`.
 *
 * A stop is the caller's own: it reaches their phones, never a destination shared with others, never
 * an alarm rule. `mutedForAllDeviceIds` is the other thing, the house-wide switch of an administrator.
 */
import { z } from 'zod'

import { isMissingProcedureError, trpcErrorCode } from '../auth/missing-procedure.js'
import { CommandAnswerUnreadableError } from '../lib/command-error-text.js'
import { withQueryDeadline } from './query-deadline.js'
import { trpcLeafCall } from './trpc-leaf-call.js'

const CAP = 'notificationRules'

const MyDeviceStopsSchema = z.object({
  stoppedDeviceIds: z.array(z.number().int()),
  mutedForAllDeviceIds: z.array(z.number().int()),
})
const SetMyDeviceStopSchema = z.object({ success: z.literal(true) })

/** `supported: false`: this hub is older than the personal stop, which is an answer and not a failure. */
export type MyDeviceStops =
  | { readonly supported: false }
  | { readonly supported: true; readonly stopped: ReadonlySet<number>; readonly mutedForAll: ReadonlySet<number> }

/**
 * The hub has no such method: no procedure at all, or a newer router over an addon that lacks it. An
 * addon that is not running is neither: reading that as "older hub" would bring back a button that
 * silences the camera for the whole house.
 */
function isWithoutMyStops(error: unknown): boolean {
  if (isMissingProcedureError(error) || trpcErrorCode(error) === 'NOT_IMPLEMENTED') return true
  return error instanceof Error && error.message.includes('does not implement')
}

export async function readMyDeviceStops(trpcClient: unknown): Promise<MyDeviceStops> {
  let raw: unknown
  try {
    raw = await withQueryDeadline(trpcLeafCall(trpcClient, [CAP, 'listMyDeviceStops'], 'query', {}), `${CAP}.listMyDeviceStops`)
  } catch (error) {
    if (isWithoutMyStops(error)) return { supported: false }
    throw error
  }
  const answer = MyDeviceStopsSchema.parse(raw)
  return { supported: true, stopped: new Set(answer.stoppedDeviceIds), mutedForAll: new Set(answer.mutedForAllDeviceIds) }
}

export async function writeMyDeviceStop(trpcClient: unknown, input: { readonly deviceId: number; readonly stopped: boolean }): Promise<void> {
  const raw = await trpcLeafCall(trpcClient, [CAP, 'setMyDeviceStop'], 'mutate', input)
  if (!SetMyDeviceStopSchema.safeParse(raw).success) throw new CommandAnswerUnreadableError(`${CAP}.setMyDeviceStop answered something else`)
}
