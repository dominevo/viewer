/**
 * TimelineToolbarInline — the inline toolbar above the heatmap.
 *
 * Three glass surfaces (planning#1302), dense `GlassActionBar`s {@link TOOLBAR_CONTROL_SIZE} per segment:
 *   1. nav — back, a glass disc
 *   2. date — ‹ date › (one bar)
 *   3. actions — linked · PTZ · cog · quality · camera switch (one bar)
 *
 * The legend ("help") button left this bar on the operator's decision
 * (2026-10-21); the camera switch took its place at the end of the actions
 * capsule.
 *
 * Presentational only — toggles are driven by props.
 */
import React, { memo, useCallback, useMemo, useState } from 'react'
import { View, Text, Pressable, StyleSheet, type LayoutChangeEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { useTimelineScale } from './TimelineScaleProvider.js'
import {
  ChevronLeft,
  ChevronRight,
  Video,
  Calendar,
  Check,
  ChevronDown,
  Settings,
  Lightbulb,
  Move,
  Gauge,
} from '../../../lib/icons.js'

import { BatteryBadge } from '../BatteryBadge.js'
import { NetworkLinkBadge, networkLinkBadgeVisible } from '../NetworkLinkBadge.js'
import {
  StatusBadgeButton,
  StatusDetailPopover,
  useStatusDetail,
} from '../StatusDetailPopover.js'
import { batteryDetailLines, networkLinkDetailLines } from '../status-detail-lines.js'
import { StreamBadge, streamBadgeVisible } from '../StreamBadge.js'
import type { BatteryStatus } from '../../../data/use-battery.js'
import type { NetworkLinkStatus } from '../../../data/use-network-link.js'
import { GlassActionBar, type GlassActionBarEntry } from '../../ui/GlassActionBar.js'
import { GlassButton } from '../../ui/GlassButton.js'
import { hapticTap } from '../../../lib/haptics.js'
import { fitToolbar, type ToolbarActionId } from './timeline-toolbar-fit.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { GLASS_BAR, SPACING } from '../../../theme/tokens.js'

/** Width of a segment of this toolbar's bars (and the status slots' height basis); the bars are `GLASS_BAR.denseInset` taller. */
export const TOOLBAR_CONTROL_SIZE = 36

export interface TimelineToolbarInlineProps {
  readonly onBack: () => void
  /** Hide the back arrow — the wide layout's rail lives beside the app
   *  sidebar, which already provides navigation. Default false (mobile). */
  readonly hideBack?: boolean
  /** Date pill label in the requested format (full / short / day number). */
  readonly dateLabel: () => string
  /** The date's caption in the room a bar chip has ("Yday", "3 Dec"). */
  readonly dateCompactLabel?: () => string
  /** The bare day number: the chip when even the compact caption does not fit. */
  readonly dateDayLabel?: () => string
  /** The camera this toolbar belongs to — the status card shows its stream. */
  readonly deviceId?: number
  readonly battery?: BatteryStatus | null
  /** The camera's own link (wifi / cellular); absent for wired ones. */
  readonly networkLink?: NetworkLinkStatus | null
  readonly onOpenDatePicker?: () => void
  /** The date pill's ‹ › : step the playhead one local day back / forward (planning#1294). */
  readonly onShiftDay?: (delta: -1 | 1) => void
  /** The next day would lie in the future: the › arrow is disabled. */
  readonly nextDayDisabled?: boolean
  /** Jump to another camera. Absent ⟺ no button (a wall, or a tablet whose
   *  camera shelf already does this). */
  readonly onPickCamera?: () => void
  readonly cameraPickerOpen?: boolean

  /**
   * Gone from this bar, on the operator's decision (2026-09-02), and gone
   * rather than hidden behind a flag: PTZ, the linked-devices panel and the
   * capture menu (snapshot + recording export).
   *
   * The reason is the same for all three and it is what this bar BECAME. It is
   * no longer one camera's toolbar: the timeline under it aggregates every
   * camera in the view, so a control here has to mean something for a SET.
   * See `TimelineSingleCameraBindings`.
   */
  readonly menuOpen?: boolean
  readonly onToggleMenu?: () => void
  readonly onOpenLinkedDevices?: () => void
  readonly linkedDevicesOpen?: boolean
  readonly onOpenPtz?: () => void
  readonly ptzOpen?: boolean
  readonly qualityOpen?: boolean
  readonly onToggleQuality?: () => void
  readonly qualityLabel?: string
  /** The short tier word the shell bar's quality badge wears ("HD"); absent = `qualityLabel`. */
  readonly qualityBadge?: string
  readonly qualityOptions?: readonly QualityOption[]
  readonly qualityValue?: string
  readonly onSelectQuality?: (value: string) => void
}

/** One selectable stream tier in the quality drop-down. */
export interface QualityOption {
  readonly value: string
  readonly label: string
}


export const TimelineToolbarInline = memo(function TimelineToolbarInline(
  props: TimelineToolbarInlineProps,
) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const ui = useTimelineScale()
  const status = useStatusDetail()

  const showNav = !props.hideBack

  // What the row can hold. Measured, not assumed: in the landscape drawer the
  // widest header is wider than the panel, and what did not fit used to be
  // clipped off-screen. The notch side's inset narrows the budget too.
  const insets = useSafeAreaInsets()
  const [rowWidth, setRowWidth] = useState<number | null>(null)
  const onRowLayout = useCallback((e: LayoutChangeEvent): void => {
    const width = Math.round(e.nativeEvent.layout.width)
    setRowWidth((prev) => (prev === width ? prev : width))
  }, [])

  const present = useMemo((): readonly ToolbarActionId[] => {
    const ids: ToolbarActionId[] = []
    if (props.onOpenLinkedDevices != null) ids.push('linked')
    if (props.onOpenPtz != null) ids.push('ptz')
    if (props.onToggleMenu != null) ids.push('settings')
    if (props.qualityLabel !== undefined) ids.push('quality')
    if (props.onPickCamera != null) ids.push('camera')
    return ids
  }, [props.onOpenLinkedDevices, props.onOpenPtz, props.onToggleMenu, props.qualityLabel, props.onPickCamera])

  const batteryShown = Boolean(props.battery)
  const linkShown = Boolean(networkLinkBadgeVisible(props.networkLink) && props.networkLink)
  const streamShown =
    props.deviceId !== undefined &&
    streamBadgeVisible({ batteryVisible: batteryShown, linkVisible: linkShown })
  const fit = fitToolbar({
    rowWidth,
    insetRight: insets.right,
    showBack: showNav,
    actions: present,
    statusBadges: Number(batteryShown) + Number(linkShown) + Number(streamShown),
    dayArrows: props.onShiftDay !== undefined,
  })
  // Every button is always drawn; the fit only compacts how (gaps, date format,
  // quality glyph, control size). The bars are `GLASS_BAR.denseInset` taller than their segments.
  const size = fit.controlSize
  const barHeight = size + GLASS_BAR.denseInset
  const ICON = Math.round(size * 0.5)
  const statusSlot = useMemo(() => ({ height: barHeight }), [barHeight])
  const showActions = present.length > 0

  const dateItems = useMemo((): readonly GlassActionBarEntry[] => {
    const items: GlassActionBarEntry[] = []
    if (props.onShiftDay !== undefined) {
      items.push({
        id: 'prev',
        icon: ChevronLeft,
        label: t('v2.theater.prevDay'),
        testID: 'timeline-day-prev',
        onPress: () => props.onShiftDay?.(-1),
      })
    }
    items.push({
      id: 'date',
      icon: Calendar,
      label: t('v2.theater.selectDate'),
      caption: fit.dateFormat === 'day' && props.dateDayLabel !== undefined ? props.dateDayLabel() : props.dateLabel(),
      onPress: () => props.onOpenDatePicker?.(),
    })
    if (props.onShiftDay !== undefined) {
      items.push({
        id: 'next',
        icon: ChevronRight,
        label: t('v2.theater.nextDay'),
        testID: 'timeline-day-next',
        disabled: props.nextDayDisabled === true,
        onPress: () => props.onShiftDay?.(1),
      })
    }
    return items
  }, [t, fit.dateFormat, props.onShiftDay, props.dateLabel, props.dateDayLabel, props.onOpenDatePicker, props.nextDayDisabled])

  const actionItems: GlassActionBarEntry[] = []
  if (props.onOpenLinkedDevices) {
    actionItems.push({
      id: 'linked',
      icon: Lightbulb,
      label: t('v2.linkedDevices.title', 'Linked devices'),
      active: props.linkedDevicesOpen === true,
      onPress: props.onOpenLinkedDevices,
    })
  }
  if (props.onOpenPtz) {
    actionItems.push({ id: 'ptz', icon: Move, label: t('v2.ptz.title', 'PTZ'), active: props.ptzOpen === true, onPress: props.onOpenPtz })
  }
  if (props.onToggleMenu) {
    actionItems.push({
      id: 'settings',
      icon: Settings,
      label: t('v2.cameraMenu.title'),
      active: props.menuOpen === true,
      onPress: props.onToggleMenu,
    })
  }
  if (props.qualityLabel !== undefined) {
    actionItems.push({
      id: 'quality',
      icon: Gauge,
      label: fit.qualityIconOnly
        ? `${t('v2.theater.quality', 'Quality')}: ${props.qualityLabel}`
        : t('v2.theater.quality', 'Quality'),
      ...(fit.qualityIconOnly ? {} : { caption: props.qualityLabel, appearance: 'badge' as const }),
      active: props.qualityOpen === true,
      expanded: props.qualityOpen === true,
      onPress: () => props.onToggleQuality?.(),
    })
  }
  if (props.onPickCamera) {
    actionItems.push({
      id: 'camera',
      icon: Video,
      label: t('v2.cameraSwitcher.title'),
      active: props.cameraPickerOpen === true,
      expanded: props.cameraPickerOpen === true,
      testID: 'timeline-nav-camera',
      onPress: props.onPickCamera,
    })
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
      <View
        style={[
          styles.row,
          { gap: fit.gap, paddingLeft: fit.padding, paddingRight: fit.padding + insets.right, minHeight: barHeight + SPACING.md * 2 },
        ]}
        onLayout={onRowLayout}
      >
        {showNav ? (
          <View testID="timeline-nav-capsule">
            <GlassButton
              size={barHeight}
              onPress={props.onBack}
              label={t('v2.common.back')}
              testID="timeline-nav-back"
            >
              <ChevronLeft size={GLASS_BAR.glyph} color={colors.foreground} />
            </GlassButton>
          </View>
        ) : null}

        <GlassActionBar testID="timeline-date-pill" items={dateItems} segment="dense" height={barHeight} shadow />

        <View style={styles.spacer} />

        {props.battery ? (
          <View style={[styles.statusSlot, statusSlot]}>
            <StatusBadgeButton subject="battery" lines={batteryDetailLines(props.battery)} controller={status}>
              <BatteryBadge battery={props.battery} colors={colors} size={ICON} compact neutral="foreground" />
            </StatusBadgeButton>
          </View>
        ) : null}
        {networkLinkBadgeVisible(props.networkLink) && props.networkLink ? (
          <View style={[styles.statusSlot, statusSlot]}>
            <StatusBadgeButton subject="link" lines={networkLinkDetailLines(props.networkLink)} controller={status}>
              <NetworkLinkBadge link={props.networkLink} colors={colors} size={ICON} compact neutral="foreground" />
            </StatusBadgeButton>
          </View>
        ) : null}
        {streamShown ? (
          <View style={[styles.statusSlot, statusSlot]}>
            <StatusBadgeButton subject="stream" lines={[]} controller={status}>
              <StreamBadge colors={colors} size={ICON} neutral="foreground" />
            </StatusBadgeButton>
          </View>
        ) : null}

        {showActions ? (
          // Menu is a SIBLING of the clipped GlassSurface — overflow:hidden on
          // the bar would otherwise cut the drop-down (reviewer, 1.0.636).
          <View style={styles.actionsOuter} testID="timeline-actions-capsule">
            <GlassActionBar items={actionItems} segment="dense" height={barHeight} shadow />
            {props.qualityOpen && props.qualityOptions && props.qualityOptions.length > 0 ? (
              <View
                style={[
                  styles.qualityMenu,
                  {
                    // Sit under the quality segment: the camera switch (when present)
                    // is the only control to its right, one segment wide.
                    right: GLASS_BAR.padX + (props.onPickCamera ? size : 0),
                    marginTop: SPACING.xs,
                    borderRadius: ui.radius.lg,
                    backgroundColor: colors.backgroundElevated,
                    borderColor: colors.border,
                  },
                ]}
                accessibilityRole="menu"
              >
                {props.qualityOptions.map((option) => {
                  const active = option.value === props.qualityValue
                  return (
                    <Pressable
                      key={option.value}
                      onPress={() => {
                        hapticTap()
                        props.onSelectQuality?.(option.value)
                      }}
                      style={styles.qualityRow}
                      accessibilityRole="menuitem"
                      accessibilityState={{ selected: active }}
                    >
                      <Text
                        style={{
                          fontSize: 13,
                          color: active ? colors.primary : colors.foreground,
                          fontWeight: active ? '700' : '500',
                        }}
                      >
                        {option.label}
                      </Text>
                      {active ? <Check size={14} color={colors.primary} /> : null}
                    </Pressable>
                  )
                })}
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      <StatusDetailPopover
        controller={status}
        battery={props.battery}
        link={props.networkLink}
        {...(props.deviceId === undefined ? {} : { deviceId: props.deviceId })}
        colors={colors}
        placement="below"
      />
    </View>
  )
})

const styles = StyleSheet.create({
  container: {
    borderBottomWidth: 1,
    zIndex: 20,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'nowrap',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  spacer: {
    flex: 1,
    minWidth: 0,
    flexShrink: 1,
  },
  statusSlot: {
    justifyContent: 'center',
    paddingHorizontal: SPACING.xs,
  },
  actionsOuter: {
    position: 'relative',
    zIndex: 40,
    flexShrink: 0,
  },
  qualityMenu: {
    position: 'absolute',
    top: '100%',
    minWidth: 132,
    borderWidth: 1,
    paddingVertical: 4,
    zIndex: 40,
    elevation: 8,
  },
  qualityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
})
