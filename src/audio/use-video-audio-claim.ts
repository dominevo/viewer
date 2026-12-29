import { useState } from 'react'

import { useAudioClaim } from './use-audio-claim.js'

/** The player events a video claim listens to; spread them on a `react-native-video` `<Video>`. */
export interface VideoClaimEvents {
  /** The player's own playing flag: false for a pause from the system or the native controls, and while buffering. */
  readonly onPlaybackStateChanged: (e: { readonly isPlaying: boolean }) => void
  readonly onEnd: () => void
  readonly onError: () => void
}

export interface VideoClaimInput {
  /** The caller's own reading of "this video is meant to be heard": mounted, not paused, not muted. */
  readonly enabled: boolean
  /** Identity of the loaded source: a silence reported for one source never carries over to the next. */
  readonly sourceKey: string
  /** A looping video does not go quiet at its end. */
  readonly looping?: boolean
}

/**
 * Holds the 'video' audio claim while a video is audible: enabled by the caller AND not known to be silent. The
 * player is believed to play until it says otherwise — a pause, the end or an error — and a new `isPlaying: true`
 * brings the claim back. `onProgress` is not used: handing it to the player turns its progress ticks on.
 */
export function useVideoAudioClaim({ enabled, sourceKey, looping = false }: VideoClaimInput): VideoClaimEvents {
  const [silentKey, setSilentKey] = useState<string | null>(null)
  // A pause by prop ends whatever the player last said: the next play starts from "believed to play".
  if (!enabled && silentKey !== null) setSilentKey(null)
  useAudioClaim('video', enabled && silentKey !== sourceKey)
  return {
    onPlaybackStateChanged: (e) => setSilentKey(e.isPlaying ? null : sourceKey),
    onEnd: () => {
      if (!looping) setSilentKey(sourceKey)
    },
    onError: () => setSilentKey(sourceKey),
  }
}
