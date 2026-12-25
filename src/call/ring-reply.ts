/**
 * Tells the hub what this phone did with a ring (planning#972): `answerCall` stops the other phones ringing,
 * `declineCall` ends the ring when every phone declined. Best effort: the hub's own 30 s timer ends a ring nobody
 * replied to, so a reply is tried while the hub cannot be reached, for as long as a ring lasts, then logged and dropped.
 */
import { DEFAULT_COMMAND_SEND_LIMIT_MS, isHubNotConnectedError } from '@dominevo/sdk'

import { capMutateOrThrow } from '../data/cap-query.js'

export type RingReply = 'answer' | 'decline'

export interface RingReplyPorts {
  /** The hub client, once connected to `serverId`; null until then. */
  client(serverId: string | null): Record<string, unknown> | null
  /** This phone's device id at that hub (its push registration). */
  deviceIdFor(serverId: string | null): Promise<number | null>
  installationId(): Promise<string>
  /** Epoch ms. */
  now(): number
  sleep(ms: number): Promise<void>
  warn(message: string, detail: Readonly<Record<string, unknown>>): void
}

/** How long the hub lets a ring ring (its `DOORBELL_CALL_RING_MS`, held equal by the spec). */
export const RING_LIFE_MS = 30_000
export const REPLY_RETRY_MS = 750

export async function replyToRing(
  reply: RingReply,
  input: { readonly callId: string; readonly serverId: string | null },
  ports: RingReplyPorts,
): Promise<boolean> {
  // The sdk may hold a reply for its whole send limit: the last one starts early enough to end within the ring.
  const lastStart = ports.now() + RING_LIFE_MS - DEFAULT_COMMAND_SEND_LIMIT_MS
  while (ports.now() <= lastStart) {
    // At wake the server switch may still be connecting.
    const client = ports.client(input.serverId)
    if (client === null) {
      await ports.sleep(REPLY_RETRY_MS)
      continue
    }
    const deviceId = await ports.deviceIdFor(input.serverId)
    if (deviceId === null) {
      ports.warn('ring reply: this phone has no registration at that hub', { reply })
      return false
    }
    try {
      const payload = { deviceId, installationId: await ports.installationId(), callId: input.callId }
      const answer =
        reply === 'answer'
          ? await capMutateOrThrow(client, 'personalDeviceSelf', 'answerCall', payload)
          : await capMutateOrThrow(client, 'personalDeviceSelf', 'declineCall', payload)
      return answer.known
    } catch (error: unknown) {
      // Only a reply that never reached the hub is sent again: any other may have run, or was refused.
      if (!isHubNotConnectedError(error)) {
        ports.warn('ring reply failed', { reply, error: error instanceof Error ? error.message : String(error) })
        return false
      }
      await ports.sleep(REPLY_RETRY_MS)
    }
  }
  ports.warn('ring reply: the hub was not connected in time', { reply })
  return false
}
