/**
 * ZoneOverlayLayer — a camera's zones (outline + name) over a picture, the ONE
 * renderer behind the live stream and the track detail's full frame.
 *
 * Two parts, because the two things have opposite zoom behaviour:
 *   - the OUTLINES ride a layer with the picture's own transform, so a zone
 *     stays glued to what it encloses while the operator pinches and pans;
 *     the stroke is non-scaling, so a zoomed zone keeps its line weight;
 *   - the NAMES are solid chips (surface + foreground: the same contrast on
 *     any background) of constant on-screen size. Each is placed by projecting
 *     its anchor through the same transform and clamping it into the visible
 *     box, so a zone scrolled half out of view still shows its name.
 *
 * `transform` is the live render transform; omitted, the picture is at rest
 * (a host that zooms the whole node, like `ZoomableImage`, transforms this
 * layer with it). Non-interactive.
 */
import React, { memo, useCallback } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { LayoutChangeEvent } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated'
import Svg, { Polygon } from 'react-native-svg'

import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING } from '../../theme/tokens.js'
import { polygonBounds } from './theater/zone-polygon.js'
import { NO_ZOOM, zoneChipPosition, type PxBox, type ZoomTransform } from './zone-projection.js'

/** How a zone reads against the others: `visited` is drawn in the accent,
 *  `dimmed` recedes, `normal` is the plain outline. */
export type ZoneEmphasis = 'normal' | 'visited' | 'dimmed'

export interface OverlayZone {
  readonly id: string | number
  readonly name: string
  readonly points: readonly { readonly x: number; readonly y: number }[]
  readonly emphasis?: ZoneEmphasis
}

export interface ZoneOverlayLayerProps {
  readonly zones: readonly OverlayZone[]
  /** The measured box (px) the 0..1 geometry is projected onto. */
  readonly box: PxBox
  /** The picture's live render transform; omitted = at rest. */
  readonly transform?: SharedValue<ZoomTransform>
}

const STROKE = 1.5
const DIMMED_OPACITY = 0.45

export const ZoneOverlayLayer = memo(function ZoneOverlayLayer({
  zones,
  box,
  transform,
}: ZoneOverlayLayerProps): React.JSX.Element | null {
  const { colors } = useTheme()
  const rest = useSharedValue<ZoomTransform>(NO_ZOOM)
  const live = transform ?? rest
  const layerStyle = useAnimatedStyle(() => {
    const t = live.value
    return { transform: [{ translateX: t.tx }, { translateY: t.ty }, { scale: t.scale }] }
  })
  if (box.width <= 0 || box.height <= 0) return null
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Animated.View style={[StyleSheet.absoluteFill, layerStyle]}>
        <Svg style={StyleSheet.absoluteFill}>
          {zones.map((zone) => {
            const dimmed = zone.emphasis === 'dimmed'
            const color = zone.emphasis === 'visited' ? colors.primary : colors.info
            return (
              <Polygon
                key={zone.id}
                points={zone.points.map((p) => `${p.x * box.width},${p.y * box.height}`).join(' ')}
                fill={dimmed ? 'none' : `${color}14`}
                stroke={color}
                strokeOpacity={dimmed ? DIMMED_OPACITY : 1}
                strokeWidth={zone.emphasis === 'visited' ? STROKE * 1.5 : STROKE}
                vectorEffect="non-scaling-stroke"
              />
            )
          })}
        </Svg>
      </Animated.View>
      {zones.map((zone) => (
        <ZoneNameChip key={zone.id} zone={zone} box={box} live={live} />
      ))}
    </View>
  )
})

interface ZoneNameChipProps {
  readonly zone: OverlayZone
  readonly box: PxBox
  readonly live: SharedValue<ZoomTransform>
}

function ZoneNameChip({ zone, box, live }: ZoneNameChipProps): React.JSX.Element | null {
  const { colors } = useTheme()
  const chipW = useSharedValue(0)
  const chipH = useSharedValue(0)
  const bounds = polygonBounds([...zone.points])
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      chipW.set(e.nativeEvent.layout.width)
      chipH.set(e.nativeEvent.layout.height)
    },
    [chipW, chipH],
  )
  const topLeftX = bounds?.x ?? 0
  const topLeftY = bounds?.y ?? 0
  const style = useAnimatedStyle(() => {
    const p = zoneChipPosition(
      { x: topLeftX, y: topLeftY },
      { width: chipW.value, height: chipH.value },
      box,
      live.value,
    )
    return { transform: [{ translateX: p.x }, { translateY: p.y }] }
  })
  if (bounds === null) return null
  return (
    <Animated.View
      onLayout={onLayout}
      style={[
        styles.chip,
        {
          backgroundColor: colors.surface,
          borderColor: zone.emphasis === 'visited' ? colors.primary : colors.border,
          opacity: zone.emphasis === 'dimmed' ? DIMMED_OPACITY + 0.3 : 1,
        },
        style,
      ]}
    >
      <Text numberOfLines={1} style={[styles.chipText, { color: colors.foreground }]}>
        {zone.name}
      </Text>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  chip: {
    position: 'absolute',
    top: 0,
    left: 0,
    maxWidth: '70%',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.xs,
    paddingVertical: 1,
  },
  chipText: { fontSize: 11, fontWeight: '600' },
})
