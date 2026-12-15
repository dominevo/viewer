/**
 * TimelineCompactBar — the Wall panel's ONE control bar when the panel is small
 * (planning#1260): play/pause, LIVE, the day, zoom −/value/+, Filters, Clips.
 *
 * It replaces, in compact only, the toolbar row, the transport band, the
 * LIVE / training row and the floating tools. The controls are the same
 * callbacks the full chrome calls — only their arrangement changes; the timeline
 * body under it is untouched.
 *
 * Presentational: every state arrives as a prop.
 */
import React, { memo } from 'react'
import { View, Text, Pressable, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Calendar, ChevronDown, Clapperboard, Filter, Minus, Pause, Play, Plus } from '../../../lib/icons.js'
import { hapticTap } from '../../../lib/haptics.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { controlHitSlop, ICON, RADIUS, SPACING } from '../../../theme/tokens.js'
import { useKindPaint } from '../../../../shared/palette.js'
import { zoomSpanLabel } from './mock-data.js'
import { formatZoomSpan } from './zoom-range-label.js'
import { stepZoomIndex, type ZoomStepDirection } from './timeline-zoom-step.js'
import type { TimelineZoomMode } from './timeline-zoom-mode.js'
import { COMPACT_BAR_HEIGHT, COMPACT_CONTROL_HEIGHT } from './compact-timeline.js'

export const COMPACT_BAR_TEST_ID = 'timeline-compact-bar'
export const COMPACT_PLAY_TEST_ID = 'timeline-compact-play'
export const COMPACT_LIVE_TEST_ID = 'timeline-compact-live'
export const COMPACT_DAY_TEST_ID = 'timeline-compact-day'
export const COMPACT_ZOOM_SHORTER_TEST_ID = 'timeline-compact-zoom-shorter'
export const COMPACT_ZOOM_LONGER_TEST_ID = 'timeline-compact-zoom-longer'
export const COMPACT_ZOOM_VALUE_TEST_ID = 'timeline-compact-zoom-value'
export const COMPACT_FILTERS_TEST_ID = 'timeline-compact-filters'
export const COMPACT_CLIPS_TEST_ID = 'timeline-compact-clips'

const GLYPH = ICON.sm
const HIT_SLOP = controlHitSlop(COMPACT_CONTROL_HEIGHT)

export interface TimelineCompactBarProps {
  readonly paused: boolean
  readonly onTogglePause: () => void
  /** The timeline is at the live edge: the chip states it instead of offering the jump. */
  readonly isLive: boolean
  readonly onGoLive: () => void
  /** The day chip's caption ("Today"). */
  readonly dayLabel: string
  readonly onOpenDay: () => void
  readonly zoomIndex: number
  readonly zoomMode: TimelineZoomMode
  readonly zoomEnabled: boolean
  /** Picks a fixed span: the caller sets the mode and the index, as the floating tools do. */
  readonly onPickZoom: (index: number) => void
  readonly onFilter: () => void
  readonly filterActive: boolean
  readonly onOpenClips: () => void
  readonly clipsActive: boolean
}

export const TimelineCompactBar = memo(function TimelineCompactBar({
  paused,
  onTogglePause,
  isLive,
  onGoLive,
  dayLabel,
  onOpenDay,
  zoomIndex,
  zoomMode,
  zoomEnabled,
  onPickZoom,
  onFilter,
  filterActive,
  onOpenClips,
  clipsActive,
}: TimelineCompactBarProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const paint = useKindPaint()

  const shorter = zoomEnabled ? stepZoomIndex(zoomIndex, 'shorter') : null
  const longer = zoomEnabled ? stepZoomIndex(zoomIndex, 'longer') : null
  const step = (direction: ZoomStepDirection): void => {
    const next = direction === 'shorter' ? shorter : longer
    if (next === null) return
    hapticTap()
    onPickZoom(next)
  }
  const zoomLabel =
    zoomMode === 'auto' ? t('v2.theater.zoomAuto') : formatZoomSpan(zoomSpanLabel(zoomIndex), t)

  const chip = { backgroundColor: colors.surface }
  return (
    <View
      testID={COMPACT_BAR_TEST_ID}
      style={[styles.bar, { backgroundColor: colors.background, borderBottomColor: colors.border }]}
    >
      <Pressable
        testID={COMPACT_PLAY_TEST_ID}
        onPress={() => {
          hapticTap()
          onTogglePause()
        }}
        hitSlop={HIT_SLOP}
        style={[styles.control, styles.round, { backgroundColor: colors.primary }]}
        accessibilityRole="button"
        accessibilityLabel={paused ? t('v2.streamBar.play') : t('v2.streamBar.pause')}
      >
        {paused ? (
          <Play size={GLYPH} color={colors.primaryForeground} fill={colors.primaryForeground} />
        ) : (
          <Pause size={GLYPH} color={colors.primaryForeground} fill={colors.primaryForeground} />
        )}
      </Pressable>

      <Pressable
        testID={COMPACT_LIVE_TEST_ID}
        onPress={() => {
          hapticTap()
          onGoLive()
        }}
        disabled={isLive}
        hitSlop={HIT_SLOP}
        style={[styles.control, styles.word, { backgroundColor: isLive ? paint('live') : colors.danger }]}
        accessibilityRole="button"
        accessibilityState={{ disabled: isLive }}
        accessibilityLabel={isLive ? t('v2.theater.live') : t('v2.theater.goToLive')}
      >
        <Text numberOfLines={1} style={[styles.wordText, { color: colors.primaryForeground }]}>
          {t('v2.theater.live')}
        </Text>
      </Pressable>

      <Pressable
        testID={COMPACT_DAY_TEST_ID}
        onPress={onOpenDay}
        hitSlop={HIT_SLOP}
        style={[styles.control, styles.word, chip]}
        accessibilityRole="button"
        accessibilityLabel={t('v2.theater.selectDate')}
      >
        <Calendar size={GLYPH} color={colors.foreground} />
        <Text numberOfLines={1} style={[styles.wordText, { color: colors.foreground }]}>
          {dayLabel}
        </Text>
        <ChevronDown size={GLYPH} color={colors.foregroundMuted} />
      </Pressable>

      <View style={styles.spacer} />

      <View style={[styles.control, styles.zoom, chip]}>
        <Pressable
          testID={COMPACT_ZOOM_SHORTER_TEST_ID}
          onPress={() => step('shorter')}
          disabled={shorter === null}
          hitSlop={HIT_SLOP}
          style={{ opacity: shorter === null ? 0.35 : 1 }}
          accessibilityRole="button"
          accessibilityLabel={t('v2.theater.zoomShorter')}
        >
          <Minus size={GLYPH} color={colors.foreground} />
        </Pressable>
        <Text
          testID={COMPACT_ZOOM_VALUE_TEST_ID}
          numberOfLines={1}
          accessibilityLabel={t('v2.theater.zoomRange')}
          style={[styles.wordText, styles.zoomValue, { color: colors.foreground, opacity: zoomEnabled ? 1 : 0.4 }]}
        >
          {zoomLabel}
        </Text>
        <Pressable
          testID={COMPACT_ZOOM_LONGER_TEST_ID}
          onPress={() => step('longer')}
          disabled={longer === null}
          hitSlop={HIT_SLOP}
          style={{ opacity: longer === null ? 0.35 : 1 }}
          accessibilityRole="button"
          accessibilityLabel={t('v2.theater.zoomLonger')}
        >
          <Plus size={GLYPH} color={colors.foreground} />
        </Pressable>
      </View>

      <Pressable
        testID={COMPACT_FILTERS_TEST_ID}
        onPress={onFilter}
        hitSlop={HIT_SLOP}
        style={[styles.control, styles.round, filterActive ? { backgroundColor: colors.warningFill } : chip]}
        accessibilityRole="button"
        accessibilityState={{ selected: filterActive }}
        accessibilityLabel={t('v2.theater.filterTitle')}
      >
        <Filter size={GLYPH} color={filterActive ? colors.warningOn : colors.foreground} />
      </Pressable>

      <Pressable
        testID={COMPACT_CLIPS_TEST_ID}
        onPress={onOpenClips}
        hitSlop={HIT_SLOP}
        style={[styles.control, styles.word, clipsActive ? { backgroundColor: colors.warningFill } : chip]}
        accessibilityRole="button"
        accessibilityState={{ selected: clipsActive }}
        accessibilityLabel={t('v2.clips.title')}
      >
        <Clapperboard size={GLYPH} color={clipsActive ? colors.warningOn : colors.foreground} />
        <Text numberOfLines={1} style={[styles.wordText, { color: clipsActive ? colors.warningOn : colors.foreground }]}>
          {t('v2.clips.title')}
        </Text>
      </Pressable>
    </View>
  )
})

const styles = StyleSheet.create({
  bar: {
    height: COMPACT_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  control: {
    height: COMPACT_CONTROL_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.pill,
    flexShrink: 0,
  },
  round: { width: COMPACT_CONTROL_HEIGHT },
  word: { flexDirection: 'row', gap: SPACING.sm, paddingHorizontal: SPACING.md },
  wordText: { fontSize: 11, fontWeight: '600' },
  spacer: { flex: 1, minWidth: 0 },
  zoom: { flexDirection: 'row', gap: SPACING.md, paddingHorizontal: SPACING.md },
  zoomValue: { fontVariant: ['tabular-nums'] },
})
