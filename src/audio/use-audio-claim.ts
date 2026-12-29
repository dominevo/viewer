import { useEffect, useState } from 'react'

import { audioOwners, type AudioOwnerKind } from './audio-owners.js'

/** The claim a caller takes before the effect-based one can exist (see `useAudioClaim`). */
export interface EarlyAudioClaim {
  /** Takes the claim now, synchronously; calling it again while held does nothing. */
  take(): void
  /** Gives the early claim back (a failed or refused start); nothing happens if it is not held. */
  drop(): void
}

/**
 * Holds an audio claim of `kind` while `active` is true. The claim is released when `active` turns false, when
 * `kind` changes and on unmount — the one hook every claim point uses, so no point has a release path of its own.
 *
 * The claim of `active` is taken in an effect, after the commit. A caller that touches the audio session in the same
 * tick it flips `active` (talk-back reconfigures the session in `start()`) calls `take()` first: that claim is held
 * at once, handed over to the effect's claim with no gap the moment `active` is true, and dropped by `drop()` when
 * the caller gives up before that, and on unmount. Either way it is released exactly once.
 */
export function useAudioClaim(kind: AudioOwnerKind, active: boolean): EarlyAudioClaim {
  const [early] = useState(() => {
    let release: (() => void) | null = null
    return {
      take(): void {
        release ??= audioOwners.claim(kind)
      },
      drop(): void {
        release?.()
        release = null
      },
    }
  })
  useEffect(() => {
    if (!active) return undefined
    const mine = audioOwners.claim(kind)
    // The effect's claim is in place: the early one is redundant, and the registry was never empty in between.
    early.drop()
    return mine
  }, [kind, active, early])
  useEffect(() => early.drop, [early])
  return early
}
