/**
 * MarkingVideo — the `react-native-video` a plugin gets from the host. A screen that mounts a video
 * is a screen that plays, so its route is marked non-restorable (`useNonRestorableRoute`): coming
 * back to the app never restarts playback, and no plugin has to say so. It also holds the app's audio
 * claim while the video is audible (playing, not muted), so the speech engine never talks over it.
 */
import React, { forwardRef, useState } from 'react'
import Video, { type ReactVideoProps, type VideoRef } from 'react-native-video'

import { useAudioClaim } from '../live/use-audio-claim.js'
import { useNonRestorableRoute } from './remembering-navigation.js'

/** Identity of what is loaded, so an ended or failed source does not stay "over" once another one is loaded. */
function sourceKey(source: ReactVideoProps['source']): string {
  if (typeof source === 'object' && source !== null && typeof source.uri === 'string') return source.uri
  return String(source)
}

export const MarkingVideo = forwardRef<VideoRef, ReactVideoProps>(function MarkingVideo(props, ref) {
  useNonRestorableRoute()
  const { paused, muted, volume, repeat, source, onEnd, onError, onLoadStart, onProgress } = props
  const key = sourceKey(source)
  // The source that ended or failed; it plays again on a progress tick, a new load or another source.
  const [over, setOver] = useState<string | null>(null)
  useAudioClaim('video', paused !== true && muted !== true && volume !== 0 && over !== key)
  return (
    <Video
      {...props}
      ref={ref}
      onEnd={() => {
        if (repeat !== true) setOver(key)
        onEnd?.()
      }}
      onError={(e) => {
        setOver(key)
        onError?.(e)
      }}
      onLoadStart={(e) => {
        setOver(null)
        onLoadStart?.(e)
      }}
      onProgress={(e) => {
        if (over !== null) setOver(null)
        onProgress?.(e)
      }}
    />
  )
})
