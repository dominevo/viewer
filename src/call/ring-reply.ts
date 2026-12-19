/**
 * Tells the hub what this phone did with a ring (planning#972): `answerCall` stops the other phones ringing,
 * `declineCall` ends the ring when every phone declined. Best effort: the hub's own 30 s timer ends a ring nobody
 * replied to, so a reply that cannot be sent is logged and dropped, never retried forever.
 */
import { capMutateOrThrow } from '../data/cap-query.js'

export type RingReply = 'answer' | 'decline'

export interface RingReplyPorts {
  /** The hub client, once connected to `serverId`; null until then. */
  client(serverId: string | null): Record<string, unknown> | null
  /** This phone's device id at that hub (its push registration). */
  deviceIdFor(serverId: string | null): Promise<number | null>
  installationId(): Promise<string>
  sleep(ms: number): Promise<void>
  warn(message: string, detail: Readonly<Record<string, unknown>>): void
}

/** The switch of server may still be connecting when the call screen opens. */
export const REPLY_ATTEMPTS = 8
export const REPLY_RETRY_MS = 750

export async function replyToRing(
  reply: RingReply,
  input: { readonly callId: string; readonly serverId: string | null },
  ports: RingReplyPorts,
): Promise<boolean> {
  for (let attempt = 0; attempt < REPLY_ATTEMPTS; attempt += 1) {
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
      ports.warn('ring reply failed', { reply, error: error instanceof Error ? error.message : String(error) })
      return false
    }
  }
  ports.warn('ring reply: the hub was not connected in time', { reply })
  return false
}
