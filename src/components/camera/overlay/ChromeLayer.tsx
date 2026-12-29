/**
 * ChromeLayer — the app's own interactive chrome over a stream: the two control
 * groups (`controlsLeft` / `controlsRight`), at the corners the operator chose,
 * laid out by the shared `OverlayStack`.
 *
 * Every INDICATOR (name, doorbell, motion, audio, occupancy, stats, viewers,
 * readouts, the device pill) is drawn by the embed's one overlay component
 * (`embed/components/TileOverlayStacks`); this layer draws none of them. What it
 * does is MEASURE the groups and say how much of each corner they occupy
 * (`onReserve`, see `chrome-slots`), so the embed's stack starts after them. It
 * reports on a layout change only, never per frame.
 *
 * Must be mounted inside an `OverlayFrame`.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { View, type LayoutChangeEvent } from 'react-native'
import Animated from 'react-native-reanimated'
import { useControlsTransitions } from '../../../theme/motion.js'
import type { DiscClusters } from '../OverlayDiscGroup.js'
import type { OverlayConfig } from '../../../lib/overlay-config.js'
import { OverlayStack, type OverlayStackEntry } from './OverlayStack.js'
import { reservedSlotsFor, type ChromeMeasure } from './chrome-slots.js'
import type { ReservedSlotsEmbed } from '../../../live/overlay-bridge.js'

export interface ChromeLayerProps {
  readonly config: Pick<OverlayConfig, 'controlsLeft' | 'controlsRight' | 'order'>
  /** The two control groups. */
  readonly controls: DiscClusters
  /** The auto-hiding controls are showing. */
  readonly controlsVisible: boolean
  /** Safe-area insets (fill / landscape). */
  readonly edgePad?: { readonly left: number; readonly right: number; readonly bottom: number; readonly top?: number }
  /** What the groups occupy now — `{}` while they are hidden. */
  readonly onReserve: (slots: ReservedSlotsEmbed) => void
}

/** The control groups follow the auto-hide with the same fade the group always
 *  had; they are mounted only while visible. */
function FadingControls({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  const fade = useControlsTransitions()
  return (
    <Animated.View entering={fade.entering} exiting={fade.exiting} pointerEvents="box-none">
      {children}
    </Animated.View>
  )
}

type Side = 'left' | 'right'
type Sizes = Readonly<Record<Side, { readonly width: number; readonly height: number }>>
const NO_SIZES: Sizes = { left: { width: 0, height: 0 }, right: { width: 0, height: 0 } }

export function ChromeLayer({
  config,
  controls,
  controlsVisible,
  edgePad,
  onReserve,
}: ChromeLayerProps): React.JSX.Element {
  const [sizes, setSizes] = useState<Sizes>(NO_SIZES)
  const measure = useCallback(
    (side: Side) => (e: LayoutChangeEvent) => {
      const { width, height } = e.nativeEvent.layout
      setSizes((prev) =>
        prev[side].width === width && prev[side].height === height ? prev : { ...prev, [side]: { width, height } },
      )
    },
    [],
  )

  const entries = useMemo<readonly OverlayStackEntry[]>(() => {
    const group = (side: Side, node: React.ReactNode): React.ReactNode =>
      controlsVisible && node ? (
        <View onLayout={measure(side)} pointerEvents="box-none">
          <FadingControls>{node}</FadingControls>
        </View>
      ) : null
    return [
      { id: 'controlsLeft', anchor: config.controlsLeft, node: group('left', controls.left) },
      { id: 'controlsRight', anchor: config.controlsRight, node: group('right', controls.right) },
    ]
  }, [config.controlsLeft, config.controlsRight, controls.left, controls.right, controlsVisible, measure])

  // What the groups occupy NOW. A hidden group is unmounted, so its stale size
  // is dropped here rather than kept reserved.
  const slots = useMemo(() => {
    const measures: ChromeMeasure[] = []
    if (controlsVisible && controls.left) measures.push({ anchor: config.controlsLeft, ...sizes.left })
    if (controlsVisible && controls.right) measures.push({ anchor: config.controlsRight, ...sizes.right })
    return reservedSlotsFor(measures)
  }, [config.controlsLeft, config.controlsRight, controls.left, controls.right, controlsVisible, sizes])

  const slotsKey = JSON.stringify(slots)
  useEffect(() => {
    onReserve(slots)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotsKey, onReserve])

  return <OverlayStack entries={entries} userOrder={config.order} edgePad={edgePad} />
}
