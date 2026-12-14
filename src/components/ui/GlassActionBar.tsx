/**
 * GlassActionBar — the viewer's ONE tonal action bar (planning#1197, planning#1219).
 *
 * One glass capsule, bare glyphs, even 44 pt segments, no disc per button: the bar of a camera
 * card in the Cameras list and the bar above the stream in the camera detail are this component.
 * An action that carries a `caption` (the quality tier word) is drawn as text inside its segment.
 * `trailing` is non-button content at the end of the pill (the status badges).
 *
 * Nested in a pressable card the caller's `onPress` receives the event and stops it there.
 */
import React from 'react'
import { StyleSheet, Text, View, type GestureResponderEvent, type ViewInstance } from 'react-native'

import type { LucideIcon } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import {
  CARD_ACTION_BAR_HEIGHT,
  CARD_ACTION_GLYPH,
  CARD_ACTION_SLOP,
  CARD_ACTION_WIDTH,
} from '../camera-card-metrics.js'
import { GlassPressable } from './GlassButton.js'
import { GlassSurface } from './GlassSurface.js'

/** The pill's side padding: what the bar adds to the sum of its segments. */
export const GLASS_ACTION_BAR_PADDING = SPACING.sm
/** The dot on a narrowed glyph. */
const DOT_SIZE = 8
/** The word on a captioned segment. */
const CAPTION_FONT = 13

export interface GlassActionBarItem {
  readonly id: string
  readonly icon: LucideIcon
  /** Accessible name. */
  readonly label: string
  readonly onPress: (event: GestureResponderEvent) => void
  readonly active?: boolean
  readonly disabled?: boolean
  readonly testID?: string
  /** Receives the segment's box, for a menu that anchors to it. */
  readonly anchorRef?: React.Ref<ViewInstance>
  /** A dot on the glyph (a narrowed state). */
  readonly badge?: boolean
  readonly badgeTestID?: string
  /** A word drawn in the segment; with `appearance: 'badge'` it replaces the glyph. */
  readonly caption?: string
  readonly appearance?: 'icon' | 'pill' | 'badge'
  /** Replaces the glyph (a filled heart); the segment keeps its size and press. */
  readonly glyph?: React.ReactNode
}

export interface GlassActionBarProps {
  readonly items: readonly GlassActionBarItem[]
  /** Non-button content after the segments (status badges), inside the same pill. */
  readonly trailing?: React.ReactNode
  readonly testID?: string
}

export function GlassActionBar({ items, trailing, testID }: GlassActionBarProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <GlassSurface shadow={false} contentStyle={styles.row} testID={testID}>
      {items.map((item) => {
        const active = item.active === true
        const tone = active ? colors.primaryFill : colors.foreground
        const wordOnly = item.appearance === 'badge' && item.caption !== undefined
        const Icon = item.icon
        return (
          <View key={item.id} ref={item.anchorRef} collapsable={false}>
            <GlassPressable
              label={item.label}
              selected={active}
              disabled={item.disabled === true}
              testID={item.testID}
              hitSlop={CARD_ACTION_SLOP}
              style={item.caption === undefined ? styles.segment : styles.captioned}
              onPress={item.onPress}
            >
              {wordOnly ? null : (item.glyph ?? <Icon size={CARD_ACTION_GLYPH} color={tone} />)}
              {item.caption === undefined ? null : (
                <Text style={[styles.caption, { color: tone }]} numberOfLines={1}>
                  {item.caption}
                </Text>
              )}
              {item.badge === true ? (
                <View
                  testID={item.badgeTestID}
                  pointerEvents="none"
                  style={[styles.dot, { backgroundColor: colors.primaryFill }]}
                />
              ) : null}
            </GlassPressable>
          </View>
        )
      })}
      {trailing === undefined || trailing === null ? null : <View style={styles.trailing}>{trailing}</View>}
    </GlassSurface>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: CARD_ACTION_BAR_HEIGHT,
    paddingHorizontal: GLASS_ACTION_BAR_PADDING,
  },
  segment: {
    width: CARD_ACTION_WIDTH,
    height: CARD_ACTION_BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  captioned: {
    minWidth: CARD_ACTION_WIDTH,
    height: CARD_ACTION_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
  },
  caption: { fontSize: CAPTION_FONT, fontWeight: TYPOGRAPHY.weight.bold },
  trailing: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.sm },
  dot: { position: 'absolute', top: SPACING.sm, right: SPACING.sm, width: DOT_SIZE, height: DOT_SIZE, borderRadius: RADIUS.pill },
})
