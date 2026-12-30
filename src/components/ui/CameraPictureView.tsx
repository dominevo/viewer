/**
 * CameraPictureView — what the box of a camera picture shows: the still, and over it the live player once there is one
 * (planning#1696). The player is drawn all but invisible until it shows a picture, so the still stays in sight while the
 * stream starts and nothing flashes black. Takes no touch: whatever holds it owns tap, long press and drag.
 */
import React, { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { useTheme } from '../../theme/theme-provider.js'
import { SnapshotImage } from '../snapshot/SnapshotImage.js'
import { SkeletonBox } from './SkeletonBox.js'
import { coverBox, type PictureSize } from './camera-picture-box.js'

export type CameraPictureFit = 'cover' | 'contain'

// Said through the image's own prop: a shared component names no data hook (the design gallery draws this one).
type SnapshotSource = React.ComponentProps<typeof SnapshotImage>['source']

/** Not zero: a player that is not drawn at all may not be started by the system. */
const UNSEEN = 0.01

export interface CameraPictureViewProps {
  readonly deviceId: number
  /** `null`: no picture of this camera may be on the screen. */
  readonly still: SnapshotSource | null
  readonly fit: CameraPictureFit
  /** The measured box, `null` before the first layout. */
  readonly box: PictureSize | null
  /** The player, mounted only while there is a stream. */
  readonly live?: React.ReactNode
  /** The player has a picture to show. */
  readonly isLiveDrawn?: boolean
}

export function CameraPictureView({ deviceId, still, fit, box, live, isLiveDrawn = false }: CameraPictureViewProps): React.JSX.Element {
  const { colors } = useTheme()
  // The player always shows the whole frame: to cover, its box takes the frame's own shape, read from the still.
  const [frame, setFrame] = useState<PictureSize | null>(null)
  const liveBox = fit === 'cover' && box !== null && frame !== null ? coverBox(box, frame) : null
  return (
    <View style={[styles.fill, styles.clip, { backgroundColor: colors.backgroundElevated }]} pointerEvents="none">
      {still === null ? null : (
        <>
          <SnapshotImage
            source={still}
            deviceId={deviceId}
            style={StyleSheet.absoluteFill}
            contentFit={fit}
            onLoad={(event) => setFrame({ width: event.source.width, height: event.source.height })}
          />
          {still.isLoading && !still.hubUnresponsive ? <SkeletonBox style={StyleSheet.absoluteFill} /> : null}
        </>
      )}
      {live === undefined || live === null ? null : (
        <View style={[liveBox === null ? StyleSheet.absoluteFill : [styles.placed, liveBox], { opacity: isLiveDrawn ? 1 : UNSEEN }]} testID="camera-picture-live">
          {live}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { width: '100%', height: '100%' },
  clip: { overflow: 'hidden' },
  placed: { position: 'absolute' },
})
