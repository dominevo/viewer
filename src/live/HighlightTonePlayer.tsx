/**
 * HighlightTonePlayer — plays the tone `playHighlightSoundOnHost` queued
 * (planning#936). Mounted once, at the app root; renders nothing visible.
 *
 * One short bundled asset per tone, the volume is the player's `volume`.
 *
 * react-native-video's iOS `AudioSessionManager` rewrites the shared audio
 * category and deactivates the session when a view unmounts, which would cut a
 * live stream's audio on every tone. `disableAudioSessionManagement` opts this
 * view out: no category write or activation when it registers or its player
 * changes (`registerView`, `playerPropertiesChanged`), and `unregisterView`
 * returns before `deactivateAudioSession`. The tone plays on whatever session
 * the live view already holds. An old tone ending clears only its own request.
 */
import React from 'react'
import { Platform } from 'react-native'
import Video from 'react-native-video'
import type { HighlightSoundTone, HighlightSoundVolume } from '../../shared/highlight-actions.js'
import { log } from '../lib/logger.js'
import { useHighlightToneStore } from './highlight-sound-host.js'

/* eslint-disable @typescript-eslint/no-require-imports -- bundler asset references */
const TONE_ASSETS: Readonly<Record<HighlightSoundTone, number>> = {
  beep: require('../../assets/sounds/highlight-beep.wav'),
  chime: require('../../assets/sounds/highlight-chime.wav'),
  alert: require('../../assets/sounds/highlight-alert.wav'),
}
/* eslint-enable @typescript-eslint/no-require-imports */

export const TONE_VOLUME: Readonly<Record<HighlightSoundVolume, number>> = {
  low: 0.25,
  mid: 0.6,
  high: 1,
}

export function HighlightTonePlayer(): React.JSX.Element | null {
  const request = useHighlightToneStore((s) => s.request)
  const clear = useHighlightToneStore((s) => s.clear)
  if (Platform.OS === 'web' || request === null) return null
  return (
    <Video
      key={request.seq}
      source={TONE_ASSETS[request.tone]}
      volume={TONE_VOLUME[request.volume]}
      paused={false}
      repeat={false}
      playInBackground={false}
      disableAudioSessionManagement
      onEnd={() => clear(request.seq)}
      onError={(e) => {
        log.warn('live:highlight', 'tone playback failed', { error: JSON.stringify(e.error) })
        clear(request.seq)
      }}
      style={{ width: 0, height: 0 }}
    />
  )
}
