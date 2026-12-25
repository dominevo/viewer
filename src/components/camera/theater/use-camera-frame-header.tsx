/**
 * use-camera-frame-header — the single camera's controls, drawn by the shell frame's top bar.
 *
 * The camera detail used to carry them in its own toolbar row above the picture
 * (`TimelineToolbarInline`). On a phone and on a wide window the frame's bar is that row now,
 * in its title-less form (planning#915 S8): ‹ then the picture's navigation and context at the
 * LEFT — the date the timeline reads, the camera switch — and the controls that act on this
 * camera at the RIGHT — linked devices, PTZ, view options, quality — then the camera's status
 * badges. The camera's name is not in the bar.
 *
 * The state stays where it always was (the timeline owns the panels and the quality flag); this
 * only declares it. Returns what has to be mounted in the column rather than in the bar: the
 * status card and the quality menu.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react'
import { StyleSheet, useWindowDimensions, View, type ViewInstance } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'

import { BatteryBadge } from '../BatteryBadge.js'
import { NetworkLinkBadge, networkLinkBadgeVisible } from '../NetworkLinkBadge.js'
import { StreamBadge, streamBadgeVisible } from '../StreamBadge.js'
import {
  StatusBadgeButton,
  StatusDetailPopover,
  useStatusDetail,
} from '../StatusDetailPopover.js'
import { batteryDetailLines, networkLinkDetailLines } from '../status-detail-lines.js'
import { AnchoredMenu } from '../../ui/AnchoredMenu.js'
import type { AnchorRect } from '../../ui/dropdown-placement.js'
import { MenuRow } from '../../ui/MenuRow.js'
import { Calendar, Check, ChevronLeft, ChevronRight, Gauge, Lightbulb, Move, Settings, Video } from '../../../lib/icons.js'
import { hapticTap } from '../../../lib/haptics.js'
import { useShellRailShown } from '../../../apps/use-shell.js'
import { BAR_HIT, type BarFit } from '../../../shell/bar-fit.js'
import { fitCameraBar } from './camera-bar-fit.js'
import type { ShellActionDecl } from '../../../shell/shell-frame-types.js'
import { useShellHeader } from '../../../shell/use-shell-header.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { accentInk, GLASS_BAR_BADGES, MENU, SPACING } from '../../../theme/tokens.js'
import type { TimelineToolbarInlineProps } from './TimelineToolbarInline.js'

export const CAMERA_BAR_TEST_IDS = {
  date: 'timeline-date-pill',
  dayPrev: 'timeline-day-prev',
  dayNext: 'timeline-day-next',
  camera: 'timeline-nav-camera',
  linked: 'timeline-action-linked',
  ptz: 'timeline-action-ptz',
  settings: 'timeline-action-settings',
  quality: 'timeline-action-quality',
} as const

/**
 * Which controls stay in the bar when a phone runs out of room (higher stays; the rest go behind
 * `⋯`, `shell/bar-fit.ts`): the linked devices and PTZ stay flat (planning#1371) — they are the
 * last to leave, only when even they do not fit the line; the view options go behind `⋯` first,
 * then the quality badge.
 */
const PRIORITY = { linked: 4, ptz: 3, quality: 2, settings: 1 } as const

/** The status glyphs' size in the bar. */
const BADGE_ICON = GLASS_BAR_BADGES.icon
/** Height of one `MenuRow`, for placing the quality menu before it is measured. */
const MENU_ROW_ESTIMATE = 48

export interface CameraFrameHeaderProps extends TimelineToolbarInlineProps {
  /** Claim the frame's bar. `false` = a layout that keeps the toolbar row (the landscape drawer). */
  readonly enabled: boolean
}

export function useCameraFrameHeader(props: CameraFrameHeaderProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors, mode } = useTheme()
  const status = useStatusDetail()
  const qualityRef = useRef<ViewInstance>(null)
  const [qualityAnchor, setQualityAnchor] = useState<AnchorRect | null>(null)

  const {
    onBack,
    dateLabel,
    dateCompactLabel,
    dateDayLabel,
    onOpenDatePicker,
    onShiftDay,
    nextDayDisabled,
    onPickCamera,
    cameraPickerOpen,
    menuOpen,
    onToggleMenu,
    onOpenLinkedDevices,
    linkedDevicesOpen,
    onOpenPtz,
    ptzOpen,
    qualityOpen,
    onToggleQuality,
    qualityLabel,
    qualityBadge,
    qualityOptions,
    qualityValue,
    onSelectQuality,
    battery,
    networkLink,
    deviceId,
    enabled,
  } = props

  const dateCaption = dateLabel()

  const { width: windowWidth } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const onQualityPress = useMemo(
    () =>
      onToggleQuality === undefined
        ? undefined
        : (): void => {
            const anchor = qualityRef.current
            if (anchor === null) {
              // The badge is behind `⋯` (unmounted): hang the menu from the bar's right end,
              // where that button sits.
              setQualityAnchor({
                x: windowWidth - SPACING.lg - insets.right - BAR_HIT,
                y: 0,
                // The status inset plus the bar: the menu opens just under the bar.
                width: BAR_HIT,
                height: 2 * BAR_HIT,
              })
              onToggleQuality()
              return
            }
            anchor.measureInWindow((x, y, width, height) => {
              setQualityAnchor({ x, y, width, height })
              onToggleQuality()
            })
          },
    [onToggleQuality, windowWidth, insets.right],
  )

  // ‹ date › then the camera switch: the picture's navigation, flat at the left on every width
  // (planning#1294) — the camera switch never goes behind `⋯`.
  const leftActions = useMemo((): readonly ShellActionDecl[] => {
    const date: ShellActionDecl = {
      id: 'date',
      icon: Calendar,
      label: t('v2.theater.selectDate'),
      caption: dateCaption,
      appearance: 'pill',
      testID: CAMERA_BAR_TEST_IDS.date,
      onPress: onOpenDatePicker ?? noop,
    }
    if (onShiftDay === undefined) return [date]
    return [
      {
        id: 'dayPrev',
        icon: ChevronLeft,
        label: t('v2.theater.prevDay'),
        testID: CAMERA_BAR_TEST_IDS.dayPrev,
        onPress: () => onShiftDay(-1),
      },
      date,
      {
        id: 'dayNext',
        icon: ChevronRight,
        label: t('v2.theater.nextDay'),
        disabled: nextDayDisabled === true,
        testID: CAMERA_BAR_TEST_IDS.dayNext,
        onPress: () => onShiftDay(1),
      },
    ]
  }, [t, dateCaption, onOpenDatePicker, onShiftDay, nextDayDisabled])

  const cameraAction = useMemo(
    (): ShellActionDecl | undefined =>
      onPickCamera === undefined
        ? undefined
        : {
            id: 'camera',
            icon: Video,
            label: t('v2.cameraSwitcher.title'),
            active: cameraPickerOpen === true,
            testID: CAMERA_BAR_TEST_IDS.camera,
            onPress: onPickCamera,
          },
    [t, onPickCamera, cameraPickerOpen],
  )

  const actions = useMemo((): readonly ShellActionDecl[] => {
    const list: ShellActionDecl[] = []
    if (onOpenLinkedDevices !== undefined) {
      list.push({
        id: 'linked',
        icon: Lightbulb,
        label: t('v2.linkedDevices.title', 'Linked devices'),
        active: linkedDevicesOpen === true,
        testID: CAMERA_BAR_TEST_IDS.linked,
        priority: PRIORITY.linked,
        onPress: onOpenLinkedDevices,
      })
    }
    if (onOpenPtz !== undefined) {
      list.push({
        id: 'ptz',
        icon: Move,
        label: t('v2.ptz.title', 'PTZ'),
        active: ptzOpen === true,
        testID: CAMERA_BAR_TEST_IDS.ptz,
        priority: PRIORITY.ptz,
        onPress: onOpenPtz,
      })
    }
    if (onToggleMenu !== undefined) {
      list.push({
        id: 'settings',
        icon: Settings,
        label: t('v2.cameraMenu.title'),
        active: menuOpen === true,
        testID: CAMERA_BAR_TEST_IDS.settings,
        priority: PRIORITY.settings,
        onPress: onToggleMenu,
      })
    }
    if (qualityLabel !== undefined) {
      list.push({
        id: 'quality',
        icon: Gauge,
        label: `${t('v2.theater.quality', 'Quality')}: ${qualityLabel}`,
        appearance: 'badge',
        active: qualityOpen === true,
        testID: CAMERA_BAR_TEST_IDS.quality,
        priority: PRIORITY.quality,
        anchorRef: qualityRef,
        onPress: onQualityPress ?? noop,
      })
    }
    return list
  }, [
    t,
    onOpenLinkedDevices,
    linkedDevicesOpen,
    onOpenPtz,
    ptzOpen,
    onToggleMenu,
    menuOpen,
    qualityLabel,
    qualityOpen,
    onQualityPress,
  ])
  const qualityWord = qualityBadge ?? qualityLabel

  const batteryShown = Boolean(battery)
  const linkShown = Boolean(networkLinkBadgeVisible(networkLink) && networkLink)
  const streamShown =
    deviceId !== undefined &&
    streamBadgeVisible({ batteryVisible: batteryShown, linkVisible: linkShown })
  const right = useMemo(
    () =>
      batteryShown || linkShown || streamShown ? (
        <View style={styles.badges}>
          {battery ? (
            <StatusBadgeButton subject="battery" lines={batteryDetailLines(battery)} controller={status}>
              <BatteryBadge battery={battery} colors={colors} size={BADGE_ICON} compact neutral="foreground" />
            </StatusBadgeButton>
          ) : null}
          {linkShown && networkLink ? (
            <StatusBadgeButton subject="link" lines={networkLinkDetailLines(networkLink)} controller={status}>
              <NetworkLinkBadge link={networkLink} colors={colors} size={BADGE_ICON} compact neutral="foreground" />
            </StatusBadgeButton>
          ) : null}
          {streamShown ? (
            <StatusBadgeButton subject="stream" lines={[]} controller={status}>
              <StreamBadge colors={colors} size={BADGE_ICON} neutral="foreground" />
            </StatusBadgeButton>
          ) : null}
        </View>
      ) : null,
    [batteryShown, linkShown, streamShown, battery, networkLink, colors, status],
  )

  const phone = !useShellRailShown()
  const badgeCount = [batteryShown, linkShown, streamShown].filter(Boolean).length
  const rightWidth = badgeCount === 0 ? 0 : badgeCount * BADGE_ICON + (badgeCount - 1) * GLASS_BAR_BADGES.gap
  const available = windowWidth - 2 * SPACING.lg - insets.left - insets.right
  // The date chip wears its compact caption only where that moves no control behind `⋯` that the
  // bare day number kept in the bar (`fitCameraBar`); the tier word and the caption give way, the
  // controls and the badges do not.
  const { fit, left } = useMemo((): { readonly fit: BarFit; readonly left: readonly ShellActionDecl[] } => {
    const leftWithCamera = cameraAction === undefined ? leftActions : [...leftActions, cameraAction]
    if (!phone) {
      const captioned = actions.map((a) =>
        a.id === 'quality' && qualityWord !== undefined ? { ...a, caption: qualityWord } : a,
      )
      return { fit: { inline: captioned, overflow: [], used: 0 }, left: leftWithCamera }
    }
    const dayCaption = dateDayLabel?.() ?? dateCaption
    const layout = fitCameraBar({
      available,
      left: leftWithCamera,
      actions,
      qualityLabel: qualityWord,
      rightWidth,
      pill: true,
      leftPill: true,
      leftCompact: true,
      compactCaption: dateCompactLabel?.() ?? dayCaption,
      dayCaption,
    })
    return { fit: layout.fit, left: layout.left }
  }, [actions, qualityWord, cameraAction, phone, available, leftActions, rightWidth, dateCompactLabel, dateDayLabel, dateCaption])

  useShellHeader(
    { back: onBack, backStyle: 'plain', leftActions: left, leftSegment: 'compact', actions: fit.inline, overflowActions: fit.overflow, right },
    enabled,
  )

  const closeQuality = useCallback((): void => {
    onToggleQuality?.()
  }, [onToggleQuality])

  if (!enabled) return null
  return (
    <>
      {/* A zero-height host at the top of the column: the status card hangs under the bar. */}
      <View style={styles.statusHost} pointerEvents="box-none">
        <StatusDetailPopover
          controller={status}
          battery={battery}
          link={networkLink}
          {...(deviceId === undefined ? {} : { deviceId })}
          colors={colors}
          placement="below"
        />
      </View>
      {qualityOptions !== undefined && qualityOptions.length > 0 ? (
        <AnchoredMenu
          visible={qualityOpen === true}
          onRequestClose={closeQuality}
          anchor={qualityAnchor}
          align="end"
          fit
          minWidth={132}
          estimatedHeight={qualityOptions.length * MENU_ROW_ESTIMATE + 2 * MENU.inset}
        >
          {qualityOptions.map((option) => (
            <MenuRow
              key={option.value}
              label={option.label}
              selected={option.value === qualityValue}
              trailing={option.value === qualityValue ? <Check size={14} color={accentInk(mode)} /> : undefined}
              onPress={() => {
                hapticTap()
                onSelectQuality?.(option.value)
              }}
            />
          ))}
        </AnchoredMenu>
      ) : null}
    </>
  )
}

function noop(): void {
  // An action the camera cannot take right now keeps its place and does nothing.
}

const styles = StyleSheet.create({
  badges: { flexDirection: 'row', alignItems: 'center', gap: GLASS_BAR_BADGES.gap },
  statusHost: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 0,
    zIndex: 20,
  },
})
