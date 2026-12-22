import { useEffect } from 'react'

import { audioOwners, type AudioOwnerKind } from './audio-owners.js'

/**
 * Holds an audio claim of `kind` while `active` is true. The claim is released when `active` turns false, when
 * `kind` changes and on unmount — the one hook every claim point uses, so no point has a release path of its own.
 */
export function useAudioClaim(kind: AudioOwnerKind, active: boolean): void {
  useEffect(() => {
    if (!active) return undefined
    return audioOwners.claim(kind)
  }, [kind, active])
}
