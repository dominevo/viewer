/**
 * MarkingVideo — the `react-native-video` a plugin gets from the host. A screen that mounts a video
 * is a screen that plays, so its route is marked non-restorable (`useNonRestorableRoute`): coming
 * back to the app never restarts playback, and no plugin has to say so.
 */
import React, { forwardRef } from 'react'
import Video, { type ReactVideoProps, type VideoRef } from 'react-native-video'

import { useNonRestorableRoute } from './remembering-navigation.js'

export const MarkingVideo = forwardRef<VideoRef, ReactVideoProps>(function MarkingVideo(props, ref) {
  useNonRestorableRoute()
  return <Video {...props} ref={ref} />
})
