/**
 * Who carries the sound of a call, asked ONCE when it is answered and kept for the call (planning#1756): native says
 * so by knowing the call's state. The setting read later changes nothing.
 */
import { log } from '../lib/logger.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import type { CallSound } from './call-sound.js'

/** Native publishes a call's state from another queue: with the hub's protocol chosen it is asked again. */
export const STATE_RETRY_MS = 200
const STATE_TRIES = 4

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

export async function callSoundAtAnswer(callId: string): Promise<CallSound> {
  let chosen = false
  try {
    const kit = await import('dominevo-push-kit')
    if (!kit.isRingAvailable) return 'webrtc'
    await useDeviceSettingsStore.getState().hydrate()
    chosen = useDeviceSettingsStore.getState().settings.liveProtocol === 'hub'
    if (!kit.hasRingSound) return chosen ? 'needs-update' : 'webrtc'
    for (let tried = 1; ; tried += 1) {
      if ((await kit.ringCallState(callId)) !== null) return 'native'
      if (!chosen) return 'webrtc'
      // Never WebRTC with the hub's protocol chosen.
      if (tried === STATE_TRIES) return 'page'
      await wait(STATE_RETRY_MS)
    }
  } catch (e) {
    log.warn('ring', 'the call could not be asked for its sound', { error: e instanceof Error ? e.message : String(e) })
    // Never a second sound beside a native one that may be on.
    return chosen ? 'native' : 'webrtc'
  }
}
