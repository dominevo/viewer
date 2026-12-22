import { useEffect, useState } from 'react'

import { useAudioClaim } from '../live/use-audio-claim.js'
import { loadIntercomPort } from './intercom-native.js'
import { walkiePhaseHoldsAudio } from './intercom-model.js'

/**
 * Keeps the app's audio busy while the walkie talks or plays, wherever the user is: an incoming voice reaches the
 * phone with no screen open, so the claim cannot live in the Intercom screen. Renders nothing. A binary without the
 * walkie module never emits, so it never claims.
 */
export function WalkieAudioClaim(): null {
  const [live, setLive] = useState(false)
  useAudioClaim('walkie', live)
  useEffect(() => {
    let cancelled = false
    let unsubscribe: (() => void) | null = null
    void loadIntercomPort().then((port) => {
      if (cancelled) return
      const offPhase = port.onEvent('onWalkiePhase', (body) => setLive(walkiePhaseHoldsAudio(body['phase'])))
      const offEnded = port.onEvent('onWalkieEnded', () => setLive(false))
      unsubscribe = () => {
        offPhase()
        offEnded()
      }
    })
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [])
  return null
}
