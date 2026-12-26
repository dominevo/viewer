/**
 * AccessoryRow — one device drawn from the hub's row model (`HeroRowBody`) when
 * there is one, else the legacy row (icon, name, caption, registry control).
 *
 * The camera's Devices panel draws it only for a device the hub has no drawable
 * Row for (`DeviceRowList`'s fallback), and a plugin's device sheet for the one
 * device it shows. The panel's edit mode is `AccessoryEditRow`.
 */
import React, { memo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useRouter } from 'expo-router'

import { ChevronRight } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING } from '../../../theme/tokens.js'
import { hapticTap } from '../../../lib/haptics.js'
import type { AccessoryPanelRow } from '../../../accessories/accessory-panel-rows.js'
import { useTimelineScale } from '../theater/TimelineScaleProvider.js'
import { AccessoryControl } from '../accessory-controls/AccessoryControl.js'
import { CatalogIcon } from '../../CatalogIcon.js'
import { OfflineBadge } from '../../device/OfflineBadge.js'
import { isDeviceOffline } from '../../device/device-reachability.js'
import { heroRowKeepsShortcuts, pickAccessoryControl } from '../accessory-controls/control-registry.js'
import { HeroRowBody, rowControls } from '../../../hero/HeroRowBody.js'
import { HeroToggleSegments } from '../../../hero/HeroToggleSegments.js'
import type { HeroRowModel } from '@dominevo/types'
import { openAccessory } from './open-accessory.js'

export interface AccessoryRowProps {
  readonly row: AccessoryPanelRow
  /** The host's way to show this device's detail IN PLACE of the list. Absent
   *  (no host panel to replace) ⇒ the `/device/:id` route. */
  readonly onOpenDetails?: (row: AccessoryPanelRow) => void
  /**
   * The hub's row model for this device (`hero-layout.getRowModels`, one batch
   * for the whole list). Only a model draws the hero row; `undefined` (pending
   * or failed batch) and `null` (the hub has none) draw the legacy row.
   */
  readonly model?: HeroRowModel | null
  /** An icon the operator picked on this phone, if any. */
  readonly customIcon?: string | null
  /** This person wants no command on the row. */
  readonly noControls?: boolean
}

const ICON_SIZE = 18

export const AccessoryRow = memo(function AccessoryRow({
  row,
  onOpenDetails,
  model,
  customIcon = null,
  noControls = false,
}: AccessoryRowProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const ui = useTimelineScale()
  const router = useRouter()
  const muted = row.hidden || !row.device.online
  const accent = muted ? colors.foregroundSubtle : colors.primary
  const offline = isDeviceOffline(row.device.online)
  const nameColor = row.hidden ? colors.foregroundSubtle : offline ? colors.foregroundMuted : colors.foreground
  const vars = { device: row.label }

  // The row names the device, never its room: the panel is already one camera's place.
  const captionText = [
    row.origin === 'local' ? t('v2.accessoryPanel.localBadge') : null,
    row.hidden ? t('v2.accessoryPanel.hiddenBadge') : null,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ')

  const openDetail = (): void => openAccessory(row, router, onOpenDetails)

  if (model != null && noControls) {
    return (
      <HeroRowBody
        deviceId={row.device.id}
        name={row.label}
        online={row.device.online}
        device={row.device}
        model={{ ...model, primary: null, extras: undefined }}
        customIcon={customIcon}
        caption={captionText}
        openLabel={t('v2.deviceDetail.openFor', vars)}
        onOpen={openDetail}
      />
    )
  }

  if (model != null) {
    return (
      <HeroRowBody
        deviceId={row.device.id}
        name={row.label}
        online={row.device.online}
        device={row.device}
        model={model}
        customIcon={customIcon}
        controlKind={pickAccessoryControl(row.device).kind}
        caption={captionText}
        fallbackControl={<AccessoryControl device={row.device} />}
        shortcuts={heroRowKeepsShortcuts(row.device) ? (
          <AccessoryControl
            device={row.device}
            // A device the registry has no control for (a pet fountain) keeps its model toggle (the pump) in the group beside its timer.
            leading={pickAccessoryControl(row.device).kind === 'none' && rowControls(model).some((control) => control.kind === 'toggle')
              ? <HeroToggleSegments deviceId={row.device.id} online={row.device.online} controls={rowControls(model)} device={row.device} />
              : null}
          />
        ) : null}
        openLabel={t('v2.deviceDetail.openFor', vars)}
        onOpen={openDetail}
      />
    )
  }

  // No model (the batch is pending, failed, or the hub has none for this
  // device): the row as it always was, never a guessed one (D315).
  return (
    <View style={[styles.row, { borderBottomColor: colors.borderSubtle }]}>
      <Pressable
        onPress={() => {
          hapticTap()
          openDetail()
        }}
        accessibilityRole="button"
        accessibilityLabel={t('v2.deviceDetail.openFor', vars)}
        testID={`accessory-open-${row.device.id}`}
        style={styles.opener}
      >
        <View style={[styles.iconWrap, { backgroundColor: colors.backgroundElevated }]}>
          <CatalogIcon iconKey={row.iconKey} size={ICON_SIZE} color={accent} />
        </View>
        <View style={styles.label}>
          <Text style={[styles.name, { fontSize: ui.font.sm, color: nameColor }]} numberOfLines={1}>
            {row.label}
          </Text>
          {offline ? <OfflineBadge online={row.device.online} testID={`device-offline-${row.device.id}`} /> : null}
          {captionText !== '' ? (
            <Text style={[styles.caption, { fontSize: ui.font.xs, color: colors.foregroundSubtle }]} numberOfLines={1}>
              {captionText}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {noControls ? null : (
        <View style={styles.control}>
          <AccessoryControl device={row.device} />
        </View>
      )}
      <Pressable
        onPress={() => {
          hapticTap()
          openDetail()
        }}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={t('v2.deviceDetail.openFor', vars)}
        testID={`accessory-detail-${row.device.id}`}
        style={styles.detailButton}
      >
        <ChevronRight size={18} color={colors.foregroundSubtle} />
      </Pressable>
    </View>
  )
})

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  opener: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  label: { flex: 1, gap: 2 },
  name: { fontSize: 14, fontWeight: '500' },
  caption: { fontSize: 11 },
  detailButton: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  control: { flexShrink: 0 },
})
