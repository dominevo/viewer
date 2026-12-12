/**
 * What answering a doorbell ring does in the app (planning#972): find the saved server the ring names, make it
 * active, remember the answer (so the microphone may open without a tap) and open the call screen.
 *
 * Every dependency is a port, so the order is testable: the server switch completes BEFORE the route opens (a camera
 * id means nothing on another hub), and nothing is opened or remembered for a ring that cannot be placed.
 */
import { callRoutePath, decideRingServer, noteAnsweredCall, type AnsweredRing } from './answered-ring.js'

export type SwitchResult = 'switched' | 'failed'

export interface RingFlowPorts {
  activeServerId(): string | null
  savedServerIds(): readonly string[]
  serverIdForHub(relayHubId: string): Promise<string | null>
  switchServer(serverId: string): Promise<SwitchResult>
  navigate(path: string): void
  warn(message: string, detail: Readonly<Record<string, unknown>>): void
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
    return 'refused'
  }
  if (decision.kind === 'switch') {
    const switched = await ports.switchServer(decision.serverId)
    if (switched !== 'switched') {
      ports.warn('answered ring: the named server could not be made active; nothing opened', { deviceId: ring.deviceId })
      return 'switch-failed'
    }
  }
  noteAnsweredCall(ring.callId, decision.kind === 'switch' ? decision.serverId : ports.activeServerId())
  ports.navigate(callRoutePath(ring))
  return 'opened'
}
