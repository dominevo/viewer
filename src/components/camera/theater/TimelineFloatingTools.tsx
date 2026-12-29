/**
 * TimelineFloatingTools — the timeline's tools, floating over the list.
 *
 * Replaces the docked footer band. ONE glass bar at the BOTTOM of the tools
 * overlay, a `GlassActionBar` ({@link FLOATING_BAR_HEIGHT}, 18 pt glyphs, the 44 pt hit coming
 * from slop); Filters and Clips carry their word beside the glyph. Centred in the card column between hour labels and
 * activity lanes:
 *
 *   Filtri · Zona (if any) · `−` range `+` · Clip
 *
 * The layer is a SIBLING of the scroller (`pointerEvents="box-none"`), never
 * inside its content, and only the bar itself takes touches: the rest of the
 * layer — the scrub handle and the cards beside the bar — stays reachable. The
 * list reserves {@link floatingToolsBottomInset} at the bottom so the last
 * cards can scroll above the bar. Idle segments read `foreground` on glass;
 * an engaged one reads `accentInk`, like every glass bar.
 *
 * The range label opens Auto + presets; `−` / `+` step the same ladder
 * (`timeline-zoom-step.ts`) and disable at the ends.
 */
import React, { memo, useCallback, useMemo, useState } from 'react'
import { View, Text, Pressable, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Filter, Scan, Clapperboard, Plus, Minus } from '../../../lib/icons.js'

import { hapticTap } from '../../../lib/haptics.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING } from '../../../theme/tokens.js'
import { GlassActionBar, type GlassActionBarEntry } from '../../ui/GlassActionBar.js'
import { LANE_HEADER_HEIGHT_PX } from './TimelineLaneHeader.js'
import { FLOATING_BAR_HEIGHT, TOUCH_FLOOR } from '../../../timeline/timeline-scale-tokens.js'
import { useTimelineScale } from './TimelineScaleProvider.js'
import { zoomSpanLabel } from '../../../timeline/zoom-levels.js'
import { formatZoomSpan } from '../../../timeline/zoom-range-label.js'
import { applyZoomPick, zoomMenuOptions, zoomMenuValue, type ZoomMenuValue } from './zoom-menu.js'
import { stepZoomIndex, type ZoomStepDirection } from '../../../timeline/timeline-zoom-step.js'
import type { TimelineZoomMode } from './timeline-zoom-mode.js'

export type { ZoomMenuValue }

export type { TimelineZoomMode }

/** Minimum hit target (pt) of every floating control. */
export const FLOATING_TOOL_SIZE = TOUCH_FLOOR

/**
 * Points the scroll content reserves above the axis: the lane-header row (the
 * lane icons are fixed at the top of the body) so the first cards sit below it.
 */
export function floatingToolsTopInset(): number {
  return SPACING.sm + LANE_HEADER_HEIGHT_PX + SPACING.sm
}

/**
 * Points the scroll content reserves BELOW the last card so the bottom tools
 * bar cannot bury it: the content under a float with no matching inset is
 * unreachable, there being nothing left to scroll.
 */
export function floatingToolsBottomInset(): number {
  return SPACING.sm + FLOATING_BAR_HEIGHT + SPACING.sm
}

export interface TimelineFloatingToolsProps {
  readonly zoomIndex: number
  readonly zoomMode: TimelineZoomMode
  readonly onZoomIndexChange: (index: number) => void
  readonly onZoomModeChange: (mode: TimelineZoomMode) => void
  readonly zoomEnabled: boolean
  readonly onFilter: () => void
  readonly onZoneFilter?: () => void
  readonly onOpenClips: () => void
  readonly clipsActive: boolean
  readonly filterActive: boolean
  readonly zoneActive: boolean
  /** Same left reserve as {@link TimelineScroller}'s card band. */
  readonly leftReserve: number
  /** Same right reserve as the card band (lanes or edge padding). */
  readonly rightReserve: number
}

export const TimelineFloatingTools = memo(function TimelineFloatingTools({
  zoomIndex,
  zoomMode,
  onZoomIndexChange,
  onZoomModeChange,
  zoomEnabled,
  onFilter,
  onZoneFilter,
  onOpenClips,
  clipsActive,
  filterActive,
  zoneActive,
  leftReserve,
  rightReserve,
}: TimelineFloatingToolsProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const ui = useTimelineScale()
  const [menuOpen, setMenuOpen] = useState(false)

  const zoomOptions = useMemo(() => zoomMenuOptions(t('v2.theater.zoomAuto'), t), [t])
  const menuValue = zoomMenuValue(zoomMode, zoomIndex)
  const rangeLabel =
    zoomMode === 'auto' ? t('v2.theater.zoomAuto') : formatZoomSpan(zoomSpanLabel(zoomIndex), t)

  const pick = useCallback(
    (value: ZoomMenuValue): void => applyZoomPick(value, onZoomModeChange, onZoomIndexChange),
    [onZoomIndexChange, onZoomModeChange],
  )
  const shorter = zoomEnabled ? stepZoomIndex(zoomIndex, 'shorter') : null
  const longer = zoomEnabled ? stepZoomIndex(zoomIndex, 'longer') : null
  const step = (direction: ZoomStepDirection): void => {
    const next = direction === 'shorter' ? shorter : longer
    if (next === null) return
    hapticTap()
    setMenuOpen(false)
    pick(next)
  }

  const items: GlassActionBarEntry[] = [
    {
      id: 'filter',
      icon: Filter,
      label: t('v2.theater.filterTitle'),
      caption: t('v2.theater.filterTitle'),
      active: filterActive,
      activeTint: colors.warningFill,
      activeInk: colors.warningOn,
      onPress: () => {
        setMenuOpen(false)
        onFilter()
      },
    },
  ]
  if (onZoneFilter) {
    items.push({
      id: 'zone',
      icon: Scan,
      label: t('v2.theater.zoneFilter'),
      active: zoneActive,
      activeTint: colors.warningFill,
      activeInk: colors.warningOn,
      onPress: () => {
        setMenuOpen(false)
        onZoneFilter()
      },
    })
  }
  items.push(
    { id: 'divider-zoom', divider: true },
    { id: 'shorter', icon: Minus, label: t('v2.theater.zoomShorter'), disabled: shorter === null, onPress: () => step('shorter') },
    {
      id: 'range',
      appearance: 'badge',
      caption: rangeLabel,
      label: t('v2.theater.zoomRange'),
      expanded: menuOpen,
      active: menuOpen,
      disabled: !zoomEnabled,
      onPress: () => setMenuOpen((open) => !open),
    },
    { id: 'longer', icon: Plus, label: t('v2.theater.zoomLonger'), disabled: longer === null, onPress: () => step('longer') },
    { id: 'divider-clips', divider: true },
    {
      id: 'clips',
      icon: Clapperboard,
      label: t('v2.clips.title'),
      caption: t('v2.clips.title'),
      active: clipsActive,
      activeTint: colors.warningFill,
      activeInk: colors.warningOn,
      onPress: () => {
        setMenuOpen(false)
        onOpenClips()
      },
    },
  )
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none" accessibilityLabel={t('v2.theater.toolsLayer')}>
      <View
        style={[styles.bar, { bottom: SPACING.sm, left: leftReserve, right: rightReserve }]}
        pointerEvents="box-none"
      >
        <GlassActionBar testID="timeline-tools-bar" items={items} segment="dense" shadow />
        <View style={styles.zoomAnchor} pointerEvents="box-none">
          {menuOpen ? (
            <View
              style={[
                styles.menu,
                {
                  marginBottom: SPACING.md,
                  borderRadius: ui.radius.lg,
                  backgroundColor: colors.backgroundElevated,
                  borderColor: colors.border,
                },
              ]}
              accessibilityRole="menu"
            >
              {zoomOptions.map((option) => {
                const active = option.value === menuValue
                return (
                  <Pressable
                    key={String(option.value)}
                    onPress={() => {
                      hapticTap()
                      pick(option.value)
                      setMenuOpen(false)
                    }}
                    style={[styles.menuItem, active ? { backgroundColor: colors.primary } : null]}
                    accessibilityRole="menuitem"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={option.label}
                  >
                    <Text
                      style={{
                        fontSize: ui.font.sm,
                        fontWeight: active ? '700' : '600',
                        fontVariant: ['tabular-nums'],
                        color: active ? colors.primaryForeground : colors.foreground,
                      }}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          ) : null}
        </View>
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  /** As tall as the bar, so the range menu (`bottom: '100%'`) opens ABOVE it. */
  zoomAnchor: { position: 'relative', height: FLOATING_BAR_HEIGHT },
  menu: {
    position: 'absolute',
    bottom: '100%',
    alignSelf: 'center',
    minWidth: 120,
    borderWidth: 1,
    paddingVertical: 2,
    zIndex: 10,
  },
  menuItem: {
    minHeight: FLOATING_TOOL_SIZE,
    paddingHorizontal: SPACING.xl,
    justifyContent: 'center',
  },
})
