/**
 * The playback bar's capture block (planning#1216): record, snapshot and send
 * to training as ONE cluster of fixed width, so the trailing side of the bar
 * never changes size and the play button never moves.
 *
 * A segment that has no meaning in the state on screen stays where it is,
 * disabled and dimmed — an absent control would shift its neighbours. While a
 * capture or a selection runs, the segments are replaced IN PLACE by Discard
 * (one segment) and Accept (two), the same total width
 * (`playback-bar-fit.ts#CAPTURE_BLOCK_UNITS`).
 *
 * Presentational: the bar owns what each segment does.
 */
import React from 'react'
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native'

import { useTheme } from '../../../theme/theme-provider.js'
import { CAPTURE_SEGMENT } from './playback-bar-fit.js'
import { useTimelineScale } from './TimelineScaleProvider.js'
import { hitSlopFor } from './timeline-scale-tokens.js'

/** The block's frame: one outlined pill holding the segments side by side. */
export function CaptureBlock({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  const { colors } = useTheme()
  const ui = useTimelineScale()
  return (
    <View
      style={[
        styles.block,
        {
          height: ui.control.chip,
          borderRadius: ui.radius.lg,
          borderColor: colors.border,
          backgroundColor: colors.surfaceHover,
        },
      ]}
    >
      {children}
    </View>
  )
}

export interface CaptureSegmentProps {
  /** How many segments wide: 1 for an icon, 2 for Accept with its duration. */
  readonly span?: 1 | 2
  /** The first segment draws no divider on its left. */
  readonly first?: boolean
  readonly disabled?: boolean
  readonly label: string
  readonly onPress: () => void
  readonly testID?: string
  readonly expanded?: boolean
  /** A fill that replaces the block's own (Accept: accent, warning or danger). */
  readonly fill?: ViewStyle
  readonly children: React.ReactNode
}

/** One segment: a full-height press target `span` segments wide. */
export function CaptureSegment({
  span = 1,
  first = false,
  disabled = false,
  label,
  onPress,
  testID,
  expanded,
  fill,
  children,
}: CaptureSegmentProps): React.JSX.Element {
  const { colors } = useTheme()
  const ui = useTimelineScale()
  return (
    <Pressable
      {...(testID === undefined ? {} : { testID })}
      disabled={disabled}
      onPress={onPress}
      hitSlop={hitSlopFor(ui.control.chip)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, ...(expanded === undefined ? {} : { expanded }) }}
      style={[
        styles.segment,
        { width: ui.px(CAPTURE_SEGMENT) * span, gap: ui.space.xs },
        first ? null : { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
        fill,
        disabled ? styles.dim : null,
      ]}
    >
      {children}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  block: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: 1,
    overflow: 'hidden',
    flexShrink: 0,
  },
  segment: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  /** A segment with nothing to do in this state: drawn, and visibly not pressable. */
  dim: { opacity: 0.35 },
})
