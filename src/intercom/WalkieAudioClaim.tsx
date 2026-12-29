import { useEffect, useRef, useState } from 'react'

import { useServer } from '../app/ServerProvider.js'
import { useAudioClaim } from '../audio/use-audio-claim.js'
import { loadIntercomPort } from './intercom-native.js'
import { walkiePhaseHoldsAudio } from './intercom-model.js'

/** The hub the walkie phase was reported under; null while none is selected. */
interface WalkieHold {
  readonly held: boolean
  readonly serverId: string | null
}

const NOT_HELD: WalkieHold = { held: false, serverId: null }

/**
 * Keeps the app's audio busy while the walkie talks or plays, wherever the user is: an incoming voice reaches the
 * phone with no screen open, so the claim cannot live in the Intercom screen. Renders nothing. A binary without the
 * walkie module never emits, so it never claims.
 *
 * A hold belongs to the hub it was reported under: if the active hub changes or the user signs out, the walkie's own
 * end may never arrive, so the hold lapses with the hub instead of silencing speech until the next phase event.
 */
export function WalkieAudioClaim(): null {
  const serverId = useServer().server?.id ?? null
  const serverIdRef = useRef(serverId)
  serverIdRef.current = serverId
  const [hold, setHold] = useState<WalkieHold>(NOT_HELD)
  // The hold lapses for good with its hub: going back to the first hub must not revive it.
  if (hold.held && hold.serverId !== serverId) setHold(NOT_HELD)
  useAudioClaim('walkie', hold.held && hold.serverId === serverId)
  useEffect(() => {
    let cancelled = false
    let unsubscribe: (() => void) | null = null
    void loadIntercomPort().then((port) => {
      if (cancelled) return
      const offPhase = port.onEvent('onWalkiePhase', (body) =>
        setHold({ held: walkiePhaseHoldsAudio(body['phase']), serverId: serverIdRef.current }),
      )
      const offEnded = port.onEvent('onWalkieEnded', () => setHold(NOT_HELD))
      // A phase sent before this listener existed is not replayed: ask for the current one, after subscribing so a
      // newer event cannot slip between. An older binary has no getter and answers null, as before.
      const current = port.currentPhase()
      if (walkiePhaseHoldsAudio(current)) setHold({ held: true, serverId: serverIdRef.current })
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
