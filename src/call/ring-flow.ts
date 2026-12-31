/**
 * What answering a doorbell ring does in the app (planning#972): find the saved server the ring names, make it
 * active, remember the answer (so the microphone may open without a tap) and open the call screen.
 *
 * Every dependency is a port, so the order is testable: the server switch completes BEFORE the route opens (a camera
 * id means nothing on another hub), and nothing is opened or remembered for a ring that cannot be placed.
 */
import { callRoutePath, decideRingServer, noteAnsweredCall, type AnsweredRing } from './answered-ring.js'
import type { CallSound } from './call-sound.js'

export type SwitchResult = 'switched' | 'failed'

export interface RingFlowPorts {
  activeServerId(): string | null
  savedServerIds(): readonly string[]
  serverIdForHub(relayHubId: string): Promise<string | null>
  switchServer(serverId: string): Promise<SwitchResult>
  /** Who carries the call's sound, asked at the answer. */
  soundOf(callId: string): Promise<CallSound>
  navigate(path: string): void
  warn(message: string, detail: Readonly<Record<string, unknown>>): void
  /** The ring could not be opened: end the system call (it is already answered) and tell the user why. */
  abandon(ring: AnsweredRing, why: Exclude<RingFlowOutcome, 'opened'>): void
}

export type RingFlowOutcome = 'opened' | 'refused' | 'switch-failed'

export async function openAnsweredRing(ring: AnsweredRing, ports: RingFlowPorts): Promise<RingFlowOutcome> {
  const decision = decideRingServer({
    ringHubId: ring.hubId,
    activeServerId: ports.activeServerId(),
    savedServerIds: ports.savedServerIds(),
    serverIdForHub: ring.hubId === undefined ? null : await ports.serverIdForHub(ring.hubId),
  })
  if (decision.kind === 'refuse') {
    ports.warn('answered ring names a hub no saved server matches; nothing opened', { deviceId: ring.deviceId })
    ports.abandon(ring, 'refused')
    return 'refused'
  }
  if (decision.kind === 'switch') {
    const switched = await ports.switchServer(decision.serverId)
    if (switched !== 'switched') {
      ports.warn('answered ring: the named server could not be made active; nothing opened', { deviceId: ring.deviceId })
      ports.abandon(ring, 'switch-failed')
      return 'switch-failed'
    }
  }
  const serverId = decision.kind === 'switch' ? decision.serverId : ports.activeServerId()
  noteAnsweredCall(ring.callId, serverId, await ports.soundOf(ring.callId), ring.deviceId)
  ports.navigate(callRoutePath(ring))
  return 'opened'
}

/**
 * The server a reply (a decline) is sent to: the same placement rule as an answer, so a ring that names no known hub
 * is never declined on a guessed server when several are saved. `serverId` null is the active server.
 */
export async function serverForReply(
  ringHubId: string | undefined,
  ports: Pick<RingFlowPorts, 'activeServerId' | 'savedServerIds' | 'serverIdForHub'>,
): Promise<{ readonly placed: true; readonly serverId: string | null } | { readonly placed: false }> {
  const decision = decideRingServer({
    ringHubId,
    activeServerId: ports.activeServerId(),
    savedServerIds: ports.savedServerIds(),
    serverIdForHub: ringHubId === undefined ? null : await ports.serverIdForHub(ringHubId),
  })
  if (decision.kind === 'refuse') return { placed: false }
  return { placed: true, serverId: decision.kind === 'switch' ? decision.serverId : null }
}
