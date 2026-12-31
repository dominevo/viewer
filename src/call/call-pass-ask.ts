/**
 * `personalDeviceSelf.callPass` as the call asks it (planning#1756), its answer checked here: the hub may be of
 * another version. Nothing is logged and nothing is thrown: the answer carries a pass.
 */
import { z } from 'zod'

import { capMutateOrThrow } from '../data/cap-query.js'
import type { CallPassAnswer } from './call-pass.js'

export interface CallPassAsking {
  /** The hub client, once connected to `serverId`; null until then. */
  client(serverId: string | null): Record<string, unknown> | null
  /** This phone's device id at that hub (its push registration). */
  deviceIdFor(serverId: string | null): Promise<number | null>
  installationId(): Promise<string>
}

const answerSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ok'),
    deviceId: z.number().int().positive(),
    talk: z.boolean(),
    token: z.string().min(1),
    expiresAt: z.number(),
    hubBase: z.string().optional(),
  }),
  z.object({ status: z.literal('refused'), reason: z.enum(['unknown', 'no-access', 'camera-gone', 'camera-disabled', 'unavailable']) }),
])

/** The hub, or the client built for it, has no such method. */
function isAbsentMethod(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return /No procedure found|^personalDeviceSelf(\.callPass)? is not available$/.test(error.message)
}

export async function askCallPass(
  input: { readonly callId: string; readonly serverId: string | null },
  asking: CallPassAsking,
): Promise<CallPassAnswer> {
  try {
    const client = asking.client(input.serverId)
    const deviceId = await asking.deviceIdFor(input.serverId)
    // Connecting, or the registration is still on its way: asked again within the bounds.
    if (client === null || deviceId === null) return { status: 'unreachable' }
    const payload = { deviceId, installationId: await asking.installationId(), callId: input.callId }
    const answer = answerSchema.safeParse(await capMutateOrThrow(client, 'personalDeviceSelf', 'callPass', payload))
    return answer.success ? answer.data : { status: 'unreachable' }
  } catch (error: unknown) {
    return { status: isAbsentMethod(error) ? 'not-supported' : 'unreachable' }
  }
}
