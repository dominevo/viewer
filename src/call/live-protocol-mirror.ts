/**
 * Keeps the native copy of this device's live protocol: at start and on each change, so that a ring finds it also in a
 * closed app (planning#1756). The app only; a binary without the module, or without native sound, keeps nothing.
 */
import { log } from '../lib/logger.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'

/** The returned function stops it. */
export function followLiveProtocol(): () => void {
  let sent: 'hub' | 'webrtc' | null = null
  /** One after the other: the last word is the one kept. */
  let queue: Promise<void> = Promise.resolve()
  const mirror = (): void => {
    const { hydrated, settings } = useDeviceSettingsStore.getState()
    // Before the settings are read the default would replace what is kept.
    if (!hydrated) return
    const word = settings.liveProtocol === 'hub' ? 'hub' : 'webrtc'
    if (word === sent) return
    sent = word
    queue = queue
      .then(async () => {
        const kit = await import('dominevo-push-kit')
        await kit.setRingLiveProtocol(word)
      })
      .catch((e: unknown) => {
        sent = null
        log.warn('ring', 'the live protocol could not be kept for a ring', { error: e instanceof Error ? e.message : String(e) })
      })
  }
  const unsubscribe = useDeviceSettingsStore.subscribe(mirror)
  void useDeviceSettingsStore.getState().hydrate()
  mirror()
  return unsubscribe
}
