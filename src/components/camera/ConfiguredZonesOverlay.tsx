/**
 * ConfiguredZonesOverlay — the camera's configured zones (outline + name) over
 * the picture, when the Zones overlay is switched on (planning#749).
 *
 * Reads `zones.listZones({ deviceId })` through `useCameraZoneOutlines` and
 * hands them to the shared `ZoneOverlayLayer`, which follows the stream's zoom
 * (`transform`) and keeps each name a constant-size, in-view chip. Info-coloured
 * so it reads apart from the amber timeline filter. Non-interactive; draws
 * nothing until the list answers.
 */
import React, { memo, useCallback, useState } from 'react'
import { View, StyleSheet } from 'react-native'
import type { LayoutChangeEvent } from 'react-native'
import type { SharedValue } from 'react-native-reanimated'

import { useCameraZoneOutlines } from '../../data/use-zones.js'
import { ZoneOverlayLayer } from './ZoneOverlayLayer.js'
import type { ZoomTransform } from './zone-projection.js'

export interface ConfiguredZonesOverlayProps {
  readonly deviceId: number
  /** The stream's live render transform (`useStreamZoom().renderTransform`). */
  readonly transform?: SharedValue<ZoomTransform>
}

export const ConfiguredZonesOverlay = memo(function ConfiguredZonesOverlay({
  deviceId,
  transform,
}: ConfiguredZonesOverlayProps) {
  const { data } = useCameraZoneOutlines(deviceId, true)
  const [box, setBox] = useState({ width: 0, height: 0 })
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout
    setBox({ width, height })
  }, [])
  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout} pointerEvents="none">
      <ZoneOverlayLayer
        zones={(data ?? []).map((z) => ({ id: z.id, name: z.name, points: z.points }))}
        box={box}
        transform={transform}
      />
    </View>
  )
})
