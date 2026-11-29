/**
 * TrackFrameOverlay — the camera's zones and the track's detection box over
 * the track's clean full frame, in the detail modal.
 *
 * Both are projected onto the image's own rect inside the hero container (the
 * `contain` letterbox), and the overlay is rendered INSIDE the zoom node, so
 * it pans and zooms with the picture. The zones reuse the stream's
 * `ZoneOverlayLayer`; the box and its class label reuse `BoundingBoxOverlay`.
 * Mount it only for a kind `hostsFrameOverlay` accepts — never over a crop.
 */
import React, { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'

import { useCameraZoneOutlines } from '../../../data/use-zones.js'
import { BoundingBoxOverlay } from '../../camera/theater/detail/BoundingBoxOverlay.js'
import type { DetailDetection } from '../../camera/theater/detail/cluster-detail.js'
import { ZoneOverlayLayer } from '../../camera/ZoneOverlayLayer.js'
import { emphasiseZones, frameImageRect } from './frame-overlay.js'
import type { PixelSize } from '../../../data/track-media-groups.js'

export interface TrackFrameOverlayProps {
  readonly deviceId: number
  readonly width: number
  readonly height: number
  /** The loaded image's pixel size; nothing is drawn until it is known. */
  readonly imageSize: PixelSize | null
  readonly zonesVisited: readonly string[]
  readonly zoneNames: readonly string[]
  /** The best detection (the frame's own box); absent while it loads. */
  readonly detection: DetailDetection | null
}

export const TrackFrameOverlay = memo(function TrackFrameOverlay({
  deviceId,
  width,
  height,
  imageSize,
  zonesVisited,
  zoneNames,
  detection,
}: TrackFrameOverlayProps) {
  const { data } = useCameraZoneOutlines(deviceId, true)
  const rect = frameImageRect(imageSize, { width, height })
  const zones = useMemo(
    () => emphasiseZones(data ?? [], zonesVisited, zoneNames),
    [data, zonesVisited, zoneNames],
  )
  const detections = useMemo(() => (detection !== null ? [detection] : []), [detection])
  if (rect === null) return null
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View
        pointerEvents="none"
        style={{ position: 'absolute', left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
      >
        <ZoneOverlayLayer zones={zones} box={{ width: rect.width, height: rect.height }} />
      </View>
      <BoundingBoxOverlay detections={detections} width={width} height={height} />
    </View>
  )
})
