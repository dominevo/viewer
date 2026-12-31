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
import React, { memo, useCallback, useMemo, useRef, useState } from 'react'
import { View, Text, Pressable, StyleSheet, type ViewInstance } from 'react-native'
import { useTranslation } from 'react-i18next'

import {
  Calendar,
  ChevronDown,
  Clapperboard,
  Filter,
  Minus,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
} from '../../../lib/icons.js'
import { hapticTap } from '../../../lib/haptics.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { controlHitSlop, ICON, MENU, RADIUS, SPACING } from '../../../theme/tokens.js'
import { useKindPaint } from '../../../../shared/palette.js'
import { AnchoredMenu } from '../../ui/AnchoredMenu.js'
import { useAfterClose } from '../../ui/modal-close.js'
import { MenuRow } from '../../ui/MenuRow.js'
import type { AnchorRect } from '../../ui/dropdown-placement.js'
import { zoomSpanLabel } from '../../../timeline/zoom-levels.js'
import { formatZoomSpan } from '../../../timeline/zoom-range-label.js'
import { stepZoomIndex, type ZoomStepDirection } from '../../../timeline/timeline-zoom-step.js'
import type { TimelineZoomMode } from './timeline-zoom-mode.js'
import { zoomMenuOptions, zoomMenuValue, type ZoomMenuValue } from './zoom-menu.js'
import { withFoldedClips, type CompactMoreRow } from './compact-more-menu.js'
import { COMPACT_BAR_HEIGHT, COMPACT_CONTROL_HEIGHT, compactBarLayout } from './compact-timeline.js'

export const COMPACT_BAR_TEST_ID = 'timeline-compact-bar'
export const COMPACT_PLAY_TEST_ID = 'timeline-compact-play'
export const COMPACT_LIVE_TEST_ID = 'timeline-compact-live'
export const COMPACT_DAY_TEST_ID = 'timeline-compact-day'
export const COMPACT_ZOOM_SHORTER_TEST_ID = 'timeline-compact-zoom-shorter'
export const COMPACT_ZOOM_LONGER_TEST_ID = 'timeline-compact-zoom-longer'
export const COMPACT_ZOOM_VALUE_TEST_ID = 'timeline-compact-zoom-value'
export const COMPACT_FILTERS_TEST_ID = 'timeline-compact-filters'
export const COMPACT_CLIPS_TEST_ID = 'timeline-compact-clips'
export const COMPACT_ZOOM_MENU_TEST_ID = 'timeline-compact-zoom-menu'
export const COMPACT_MORE_TEST_ID = 'timeline-compact-more'
export const COMPACT_MORE_MENU_TEST_ID = 'timeline-compact-more-menu'
/** Row test id of a zoom preset (`auto` or the span index). */
export const compactZoomOptionTestId = (value: ZoomMenuValue): string => `timeline-compact-zoom-option-${value}`
/** Row test id of a More-menu row. */
export const compactMoreRowTestId = (id: string): string => `timeline-compact-more-${id}`

/** Height of one menu row, for placing a menu before it is measured. */
const MENU_ROW_ESTIMATE = 44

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
  /** Picks a preset span or Auto: the caller applies it with the floating tools' own rule (`applyZoomPick`). */
  readonly onPickZoom: (value: ZoomMenuValue) => void
  readonly onFilter: () => void
  readonly filterActive: boolean
  readonly onOpenClips: () => void
  readonly clipsActive: boolean
  /** The trailing More menu's rows (`compactMoreRows`). */
  readonly moreRows: readonly CompactMoreRow[]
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
  moreRows,
  hidden = false,
}: TimelineCompactBarProps & { readonly hidden?: boolean }): React.JSX.Element {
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
  const zoomOptions = useMemo(() => zoomMenuOptions(t('v2.theater.zoomAuto'), t), [t])
  const menuValue = zoomMenuValue(zoomMode, zoomIndex)
  const zoomLabel = zoomMode === 'auto' ? t('v2.theater.zoomAuto') : formatZoomSpan(zoomSpanLabel(zoomIndex), t)

  const [barWidth, setBarWidth] = useState<number | undefined>(undefined)
  const layout = compactBarLayout(barWidth)
  // Below the narrowest step Clips folds into More: the SAME clips-mode toggle.
  const shownMoreRows = withFoldedClips(moreRows, layout.clipsInMore, {
    label: t('v2.clips.title'),
    active: clipsActive,
    onOpen: onOpenClips,
  })
  const chip = { backgroundColor: colors.surface }
  return (
    <View
      testID={COMPACT_BAR_TEST_ID}
      onLayout={(event) => {
        if (!hidden) setBarWidth(event.nativeEvent.layout.width)
      }}
      style={[
        styles.bar,
        {
          backgroundColor: colors.background,
          borderBottomColor: colors.border,
        },
        // Put away (the full band has its place): kept, so a menu closes its Modal and a picked verb still happens.
        hidden ? styles.putAway : null,
      ]}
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
        <Text numberOfLines={1} style={[styles.wordText, { color: isLive ? colors.infoOn : colors.dangerOn }]}>
          {t('v2.theater.live')}
        </Text>
      </Pressable>

      <Pressable
        testID={COMPACT_DAY_TEST_ID}
        onPress={onOpenDay}
        hitSlop={HIT_SLOP}
        style={[styles.control, layout.dayCaption ? styles.word : styles.round, chip]}
        accessibilityRole="button"
        accessibilityLabel={t('v2.theater.selectDate')}
      >
        <Calendar size={GLYPH} color={colors.foreground} />
        {layout.dayCaption ? (
          <>
            <Text numberOfLines={1} style={[styles.wordText, { color: colors.foreground }]}>
              {dayLabel}
            </Text>
            <ChevronDown size={GLYPH} color={colors.foregroundMuted} />
          </>
        ) : null}
      </Pressable>

      <View style={styles.spacer} />

      <View style={[styles.control, styles.zoom, chip]}>
        {layout.zoomSteppers ? (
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
        ) : null}
        <BarMenu
          hidden={hidden}
          testID={COMPACT_ZOOM_VALUE_TEST_ID}
          menuTestID={COMPACT_ZOOM_MENU_TEST_ID}
          disabled={!zoomEnabled}
          label={t('v2.theater.zoomRange')}
          rows={zoomOptions.length}
          trigger={
            <Text
              numberOfLines={1}
              style={[styles.wordText, styles.zoomValue, { color: colors.foreground, opacity: zoomEnabled ? 1 : 0.4 }]}
            >
              {zoomLabel}
            </Text>
          }
        >
          {(close) =>
            zoomOptions.map((option) => (
              <MenuRow
                key={String(option.value)}
                testID={compactZoomOptionTestId(option.value)}
                label={option.label}
                selected={option.value === menuValue}
                onPress={() => {
                  hapticTap()
                  onPickZoom(option.value)
                  close()
                }}
              />
            ))
          }
        </BarMenu>
        {layout.zoomSteppers ? (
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
        ) : null}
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

      {layout.clipsInMore ? null : (
        <Pressable
          testID={COMPACT_CLIPS_TEST_ID}
          onPress={onOpenClips}
          hitSlop={HIT_SLOP}
          style={[
            styles.control,
            layout.clipsCaption ? styles.word : styles.round,
            clipsActive ? { backgroundColor: colors.warningFill } : chip,
          ]}
          accessibilityRole="button"
          accessibilityState={{ selected: clipsActive }}
          accessibilityLabel={t('v2.clips.title')}
        >
          <Clapperboard size={GLYPH} color={clipsActive ? colors.warningOn : colors.foreground} />
          {layout.clipsCaption ? (
            <Text
              numberOfLines={1}
              style={[styles.wordText, { color: clipsActive ? colors.warningOn : colors.foreground }]}
            >
              {t('v2.clips.title')}
            </Text>
          ) : null}
        </Pressable>
      )}

      <BarMenu
        hidden={hidden}
        testID={COMPACT_MORE_TEST_ID}
        menuTestID={COMPACT_MORE_MENU_TEST_ID}
        label={t('v2.library.moreActions')}
        rows={shownMoreRows.length}
        style={[styles.control, styles.round, chip]}
        trigger={<MoreHorizontal size={GLYPH} color={colors.foreground} />}
      >
        {(close, closeThen) =>
          shownMoreRows.map((row) =>
            row.kind === 'heading' ? (
              <Text key={row.id} style={[styles.heading, { color: colors.foregroundMuted }]}>
                {row.label}
              </Text>
            ) : (
              <MenuRow
                key={row.id}
                testID={compactMoreRowTestId(row.id)}
                label={row.label}
                {...(row.selected === undefined ? {} : { selected: row.selected })}
                {...(row.disabled === undefined ? {} : { disabled: row.disabled })}
                onPress={() => {
                  hapticTap()
                  if (row.answer === true) {
                    row.onPress()
                    close()
                    return
                  }
                  closeThen(row.onPress)
                }}
              />
            ),
          )
        }
      </BarMenu>
    </View>
  )
})

interface BarMenuProps {
  readonly testID: string
  readonly menuTestID: string
  readonly label: string
  readonly rows: number
  readonly disabled?: boolean
  /** The bar is put away: no menu stays up. */
  readonly hidden: boolean
  readonly style?: React.ComponentProps<typeof Pressable>['style']
  readonly trigger: React.ReactNode
  readonly children: (close: () => void, closeThen: (action: () => void) => void) => React.ReactNode
}

/** A bar control that opens the kit's anchored menu under itself. */
function BarMenu({
  testID,
  menuTestID,
  label,
  rows,
  disabled = false,
  hidden,
  style,
  trigger,
  children,
}: BarMenuProps): React.JSX.Element {
  const ref = useRef<ViewInstance>(null)
  const [anchor, setAnchor] = useState<AnchorRect | null>(null)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  if (hidden && open) setOpen(false)
  // A row that opens something else or changes the page under the menu waits until its window is gone (planning#1777).
  const after = useAfterClose()
  const closeThen = (action: () => void): void => after.closeThen(close, action)
  const openMenu = (): void => {
    hapticTap()
    after.drop()
    ref.current?.measureInWindow((x, y, width, height) => {
      setAnchor({ x, y, width, height })
      setOpen(true)
    })
  }
  return (
    <>
      <View ref={ref} collapsable={false}>
        <Pressable
          testID={testID}
          onPress={openMenu}
          disabled={disabled}
          hitSlop={HIT_SLOP}
          style={style}
          accessibilityRole="button"
          accessibilityState={{ disabled, expanded: open }}
          accessibilityLabel={label}
        >
          {trigger}
        </Pressable>
      </View>
      <AnchoredMenu
        visible={open}
        onRequestClose={close}
        onClosed={after.run}
        anchor={anchor}
        align="end"
        fit
        minWidth={160}
        estimatedHeight={rows * MENU_ROW_ESTIMATE + 2 * MENU.inset}
      >
        <View testID={menuTestID}>{children(close, closeThen)}</View>
      </AnchoredMenu>
    </>
  )
}

const styles = StyleSheet.create({
  putAway: { display: 'none' },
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
  word: {
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
  },
  wordText: { fontSize: 11, fontWeight: '600' },
  spacer: { flex: 1, minWidth: 0 },
  zoom: {
    flexDirection: 'row',
    gap: SPACING.md,
    paddingHorizontal: SPACING.md,
  },
  heading: {
    fontSize: 11,
    fontWeight: '600',
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.sm,
  },
  zoomValue: { fontVariant: ['tabular-nums'] },
})
