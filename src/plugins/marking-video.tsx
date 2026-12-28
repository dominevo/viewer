/**
 * MarkingVideo — the `react-native-video` a plugin gets from the host. A screen that mounts a video
 * is a screen that plays, so its route is marked non-restorable (`useClosedWhenRestored`): coming
 * back to the app never restarts playback, and no plugin has to say so. A video in a screen that came back by itself is
 * not rendered at all: the app goes to the screen below it. It also holds the app's audio
 * claim while the video is audible (playing, not muted), so the speech engine never talks over it.
 * While the frame is hidden it is paused, and plays on when the frame is back, unless the app declared it goes on out of
 * sight (`playInBackground`, the player's own word for it) or it plays elsewhere than in the frame: on a television (AirPlay)
 * or in picture in picture, where the person still sees it.
 */
import React, { forwardRef, useState } from 'react'
import Video, { type ReactVideoProps, type VideoRef } from 'react-native-video'

import { useVideoAudioClaim } from '../live/use-video-audio-claim.js'
import { useFrameVisible } from './kit-frame.js'
import { useClosedWhenRestored } from './remembering-navigation.js'

/** Identity of what is loaded, so an ended or failed source does not stay "over" once another one is loaded. */
function sourceKey(source: ReactVideoProps['source']): string {
  if (typeof source === 'object' && source !== null && typeof source.uri === 'string') return source.uri
  return String(source)
}

export const MarkingVideo = forwardRef<VideoRef, ReactVideoProps>(function MarkingVideo(props, ref) {
  const closed = useClosedWhenRestored()
  const visible = useFrameVisible()
  const [onOtherScreen, setOnOtherScreen] = useState(false)
  const [inPicture, setInPicture] = useState(false)
  const paused = props.paused === true || (!visible && props.playInBackground !== true && !onOtherScreen && !inPicture)
  const { muted, volume, repeat, source, onEnd, onError, onPlaybackStateChanged, onExternalPlaybackChange, onPictureInPictureStatusChanged } = props
  const claim = useVideoAudioClaim({
    enabled: !closed && !paused && muted !== true && volume !== 0,
    sourceKey: sourceKey(source),
    looping: repeat === true,
  })
  if (closed) return null
  return (
    <Video
      {...props}
      paused={paused}
      ref={ref}
      onPlaybackStateChanged={(e) => {
        claim.onPlaybackStateChanged(e)
        onPlaybackStateChanged?.(e)
      }}
      onExternalPlaybackChange={(e) => {
        setOnOtherScreen(e.isExternalPlaybackActive)
        onExternalPlaybackChange?.(e)
      }}
      onPictureInPictureStatusChanged={(e) => {
        setInPicture(e.isActive)
        onPictureInPictureStatusChanged?.(e)
      }}
      onEnd={() => {
        claim.onEnd()
        onEnd?.()
      }}
      onError={(e) => {
        claim.onError()
        onError?.(e)
      }}
    />
  )
})
