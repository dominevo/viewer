import { walkiePhaseHoldsAudio } from './intercom-model.js'
import { loadIntercomPort, type IntercomPort } from './intercom-native.js'

let port: IntercomPort | null = null
let loading = false

/**
 * Whether the walkie holds the audio at this instant, from its native phase. The walkie configures its audio session
 * before its phase event reaches JS (and so before `WalkieAudioClaim` claims), so anything about to touch the session
 * asks this as well as the registry.
 *
 * The port loads asynchronously: until it has, and on a binary without the module or without the getter, the answer
 * is "not holding". Never throws, never waits. The first call starts the load.
 */
export function walkieHoldsAudioNow(): boolean {
  if (port === null) {
    if (!loading) {
      loading = true
      void loadIntercomPort()
        .then((loaded) => {
          port = loaded
        })
        .catch(() => undefined)
    }
    return false
  }
  try {
    return walkiePhaseHoldsAudio(port.currentPhase())
  } catch {
    return false
  }
}
