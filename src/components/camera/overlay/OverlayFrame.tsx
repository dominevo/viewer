/**
 * OverlayFrame — the container the informational overlays over a stream are
 * laid out in.
 *
 * Wraps every overlay that sits ON the stream. It measures its container and
 * does two things:
 *
 *  1. it IS the coordinate space the overlays anchor to — the stream
 *     CONTAINER, not the letterboxed picture: `top-left` is the container's
 *     corner, so a letterboxed stream's badges sit on the bars' edge, next to
 *     the camera name, instead of floating inside the picture. (The box
 *     overlays — detections, motion — are NOT in this frame: they map onto the
 *     picture, `picture-box.ts`.) Several overlays in one corner are laid out
 *     by `OverlayStack` (`overlay-stack.ts`);
 *  2. it publishes the size multiplier for the device's overlay size level
 *     ({@link overlayScale}), which {@link useStyleScaler} / {@link useOverlayScale}
 *     read — one number every overlay multiplies its dimensions by. The scale
 *     is still a share of the RENDERED VIDEO width (`videoRectIn`), so a
 *     letterboxed stream is measured on the picture, not on the bars around it.
 *
 * An overlay rendered OUTSIDE a frame (a card in the cameras list) reads the
 * context default: scale 1, exactly what it always drew.
 *
 * The frame never takes a touch: `box-none` all the way, so the stage's tap,
 * pinch and pan reach the picture through it.
 */
import React, { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { StyleSheet, View, type LayoutChangeEvent, type TextStyle, type ViewStyle } from 'react-native'
import { useDeviceSettingsStore } from '../../../store/device-settings-store.js'
import {
  DEFAULT_VIDEO_ASPECT,
  overlayScale,
  stepScale,
  scaleStyle,
  videoRectIn,
  type Rect,
  type Size,
  type VideoFit,
} from '../../../lib/overlay-size.js'

interface OverlayMetrics {
  /** Multiplier on every overlay dimension. 1 outside a frame. */
  readonly scale: number
}

const OverlayMetricsContext = createContext<OverlayMetrics>({ scale: 1 })

/** The size multiplier of the frame this overlay sits in (1 outside one). */
export function useOverlayScale(): number {
  return useContext(OverlayMetricsContext).scale
}

type FlatStyle = ViewStyle | TextStyle

/**
 * Scales one style by the frame's multiplier: `const sx = useStyleScaler()`,
 * then `style={sx(styles.pill)}` where `styles.pill` was passed bare. Every
 * dimension (font, padding, gap, radius, width…) grows together; colours,
 * positions and weights are untouched. The identity at scale 1.
 */
export function useStyleScaler(): <T extends FlatStyle>(style: T) => T {
  const scale = useOverlayScale()
  return useCallback(<T extends FlatStyle>(style: T): T => scaleStyle(style, scale), [scale])
}

/** A single dimension (an icon size, a hit slop) scaled like the styles. */
export function useScaledPx(): (n: number) => number {
  const scale = useOverlayScale()
  return useCallback((n: number) => Math.round(n * scale * 100) / 100, [scale])
}

/**
 * Draws its children at this overlay's own size: the frame's multiplier moved
 * `step` rungs (−3…+3, 0 = the main size). Wrap ONE overlay; the context a
 * child reads is the stepped one.
 */
export function OverlayStepScale({
  step,
  children,
}: {
  readonly step: number
  readonly children: React.ReactNode
}): React.JSX.Element {
  const scale = useOverlayScale()
  const metrics = useMemo<OverlayMetrics>(() => ({ scale: stepScale(scale, step) }), [scale, step])
  return <OverlayMetricsContext.Provider value={metrics}>{children}</OverlayMetricsContext.Provider>
}

export interface OverlayFrameProps {
  /** How the player fits the picture into its box (`contain` letterboxes). */
  readonly fit: VideoFit
  /** The stream's aspect; 16:9 when unknown. */
  readonly aspect?: number
  /** Ceiling on the multiplier, for a frame much wider than a picture is read
   *  at (the whole grid wall carrying its one device-info pill). */
  readonly maxScale?: number
  readonly children: React.ReactNode
}

export function OverlayFrame({
  fit,
  aspect = DEFAULT_VIDEO_ASPECT,
  maxScale,
  children,
}: OverlayFrameProps) {
  const size = useDeviceSettingsStore((s) => s.settings.overlaySize)
  const [box, setBox] = useState<Size>({ width: 0, height: 0 })
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout
    setBox((prev) => (prev.width === width && prev.height === height ? prev : { width, height }))
  }, [])
  const rect: Rect = useMemo(() => videoRectIn(box, fit, aspect), [box, fit, aspect])
  const metrics = useMemo<OverlayMetrics>(
    () => ({ scale: overlayScale(rect.width, size, maxScale) }),
    [rect.width, size, maxScale],
  )
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none" onLayout={onLayout}>
      <OverlayMetricsContext.Provider value={metrics}>{children}</OverlayMetricsContext.Provider>
    </View>
  )
}
