/** Ends an answered call on the system's side: its talk service, and the call itself unless the system ended it. */
import { log } from '../lib/logger.js'

export interface EndCallInput {
  /** Absent when the camera of the call is not known. */
  readonly deviceId: number | undefined
  /** The hub's event id of the press; absent when the screen was opened by hand. */
  readonly callId: string | undefined
  /** `false` when the system is who said that the call is over. */
  readonly endSystemCall: boolean
}

export async function endCall({ deviceId, callId, endSystemCall }: EndCallInput): Promise<void> {
  try {
    const kit = await import('dominevo-push-kit')
    await kit.stopRingTalkService()
    if (endSystemCall && callId !== undefined) await kit.endRingCall(callId)
  } catch (e) {
    log.warn('ring', 'call teardown failed', { deviceId, error: e instanceof Error ? e.message : String(e) })
  }
}
