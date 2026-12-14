/**
 * One tile of the size editor's preview (planning#1211): a camera SNAPSHOT (no
 * live stream) with its size controls — a corner drag, a pinch, and an
 * accessible stepper. It only reports factors; the draft is the screen's.
 *
 * The drag and the pinch follow the finger with the free value and snap to the
 * nearest allowed size on release, so the preview shows what the packer will
 * draw while the gesture is in flight.
 */
import React, { useMemo, useRef } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { useTranslation } from 'react-i18next'
import { Maximize2, Minus, Plus } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { mediaScrim, RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { StreamPoster } from '../camera/StreamPoster.js'
import { availableSnaps, normalizeFactor, snapFactor, stepFactor } from '../../grid/tile-sizes.js'

const HANDLE = 28
const STEP_BUTTON = 28

export interface SizeEditorTileProps {
  readonly deviceId: number
  readonly name: string
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly factor: number
  /** The largest size this screen can hold for the grid (a wider one is disabled). */
  readonly maxFactor: number
  /** The draft changes (a free value while a gesture is in flight). */
  readonly onChange: (deviceId: number, factor: number) => void
}

function formatFactor(f: number): string {
  return `${Number.isInteger(f) ? f : f.toFixed(1)}×`
}

export function SizeEditorTile({ deviceId, name, x, y, w, h, factor, maxFactor, onChange }: SizeEditorTileProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const start = useRef(factor)
  const widthAtStart = useRef(w)
  const clamp = (f: number): number => Math.min(normalizeFactor(f), Math.max(1, maxFactor))

  const drag = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .onBegin(() => {
          start.current = factor
          widthAtStart.current = Math.max(w, 1)
        })
        .onUpdate((e) => {
          onChange(deviceId, clamp(start.current * ((widthAtStart.current + e.translationX) / widthAtStart.current)))
        })
        .onEnd((e) => {
          const free = clamp(start.current * ((widthAtStart.current + e.translationX) / widthAtStart.current))
          onChange(deviceId, snapFactor(free, maxFactor))
        }),
    // clamp closes over maxFactor
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deviceId, factor, w, maxFactor, onChange],
  )
  const pinch = useMemo(
    () =>
      Gesture.Pinch()
        .runOnJS(true)
        .onBegin(() => {
          start.current = factor
        })
        .onUpdate((e) => onChange(deviceId, clamp(start.current * e.scale)))
        .onEnd((e) => onChange(deviceId, snapFactor(clamp(start.current * e.scale), maxFactor))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deviceId, factor, maxFactor, onChange],
  )

  const snaps = availableSnaps(maxFactor)
  const canLarger = snaps.some((s) => s > factor + 1e-9)
  const canSmaller = factor > 1 + 1e-9
  const label = t('v2.gridSizes.sizeLabel', { name, factor: formatFactor(factor) })
  const scrim = mediaScrim(colors)

  return (
    <GestureDetector gesture={pinch}>
      <View
        accessible
        accessibilityLabel={label}
        accessibilityActions={[
          { name: 'increment', label: t('v2.gridSizes.larger') },
          { name: 'decrement', label: t('v2.gridSizes.smaller') },
        ]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'increment') onChange(deviceId, stepFactor(factor, 1, maxFactor))
          else onChange(deviceId, stepFactor(factor, -1, maxFactor))
        }}
        style={[styles.tile, { left: x, top: y, width: w, height: h, borderColor: colors.border, backgroundColor: colors.surface }]}
      >
        <StreamPoster deviceId={deviceId} />
        <View style={[styles.caption, { backgroundColor: scrim }]} pointerEvents="none">
          <Text numberOfLines={1} style={[styles.captionText, { color: colors.foreground }]}>
            {name}
          </Text>
          <Text style={[styles.captionText, { color: colors.foregroundMuted }]}>{formatFactor(factor)}</Text>
        </View>
        <View style={[styles.stepper, { backgroundColor: scrim }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('v2.gridSizes.smaller')}
            accessibilityState={{ disabled: !canSmaller }}
            disabled={!canSmaller}
            onPress={() => onChange(deviceId, stepFactor(factor, -1, maxFactor))}
            style={[styles.step, !canSmaller ? styles.disabled : null]}
          >
            <Minus size={16} color={colors.foreground} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('v2.gridSizes.larger')}
            accessibilityHint={canLarger ? undefined : t('v2.gridSizes.tooWide')}
            accessibilityState={{ disabled: !canLarger }}
            disabled={!canLarger}
            onPress={() => onChange(deviceId, stepFactor(factor, 1, maxFactor))}
            style={[styles.step, !canLarger ? styles.disabled : null]}
          >
            <Plus size={16} color={colors.foreground} />
          </Pressable>
        </View>
        <GestureDetector gesture={drag}>
          <View
            accessibilityLabel={t('v2.gridSizes.resize', { name })}
            style={[styles.handle, { backgroundColor: colors.primary }]}
          >
            <Maximize2 size={14} color={colors.primaryForeground} />
          </View>
        </GestureDetector>
      </View>
    </GestureDetector>
  )
}

const styles = StyleSheet.create({
  tile: { position: 'absolute', borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.md, overflow: 'hidden' },
  caption: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  captionText: { fontSize: TYPOGRAPHY.size.xs, fontWeight: '600', flexShrink: 1 },
  stepper: {
    position: 'absolute',
    left: SPACING.md,
    bottom: SPACING.md,
    flexDirection: 'row',
    borderRadius: RADIUS.pill,
    overflow: 'hidden',
  },
  step: { width: STEP_BUTTON, height: STEP_BUTTON, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.35 },
  handle: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: HANDLE,
    height: HANDLE,
    borderTopLeftRadius: RADIUS.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
