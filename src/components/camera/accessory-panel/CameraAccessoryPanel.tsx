/**
 * CameraAccessoryPanel — ONE composed panel for a camera's companion devices
 * and its function switches, mounted wherever a camera's controls are shown.
 *
 * ## Why one composition
 *
 * Until 2026-09-22 the same bricks were composed twice: the cameras-list
 * sheet (`CameraControlsOverlay`) mounted the devices list AND the function
 * switches (D62), the single-camera page mounted the devices only, and the
 * switches were reachable there through the view-options menu instead. Two
 * compositions of the same bricks drift — this file is the composition, and
 * the three hosts (the cameras-list sheet, the theater's linked-devices
 * panel, the wall's cell overlay) mount it and add nothing.
 *
 * ## What is here
 *
 *  - **Devices**, with a pencil that opens the LOCAL edit mode for every
 *    session: reorder, rename, change icon, hide, add (`AccessoryDeviceList`).
 *    Server-linked devices keep following the hub; local additions are
 *    independent; customisations apply to both. Nothing writes the hub's
 *    link set.
 *  - **Power source**, between the two: one row, only when the camera has a
 *    power source linked — the switch's state and power on / power off /
 *    restart, for whoever can reach the camera (`PowerSourceRow`).
 *  - **When the doorbell rings**, on a doorbell camera: what a press does on each
 *    of the signed-in person's own phones (`DoorbellRingSection`).
 *  - **Camera functions** (D62): `CameraSwitchGroup`, which decides by itself who
 *    may operate what — this host does not touch that gate — with, for a
 *    non-admin, the `SwitchedOffBadge` that used to sit on the
 *    camera tile, reporting the same fact, silent when nothing is off. An
 *    off switch is REPORTED off; disabled must never look like broken.
 */
import React, { useEffect, useState } from 'react'
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Check, ChevronLeft, Pencil } from '../../../lib/icons.js'
import { SheetIconButton } from '../../ui/SheetHeader.js'
import { sheetPresentation } from '../../ui/SheetModal.js'
import { DeviceDetailBody } from '../../../screens/DeviceDetailBody.js'
import { deviceSheetHeight } from '../../../screens/device-sheet-size.js'
import {
  deviceCardSession,
  dropParkedDeviceCard,
  subscribeDeviceCardSession,
} from '../../../device-embed/device-card-session.js'
import { markDeviceEmbed, resetDeviceEmbedClock } from '../../../device-embed/device-embed-timing.js'
import { useDropHiddenDocument } from '../../../device-embed/use-hidden-device-document.js'
import type { AccessoryPanelRow } from '../../../accessories/accessory-panel-rows.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING } from '../../../theme/tokens.js'
import { hapticTap } from '../../../lib/haptics.js'
import { useIsAdmin } from '../../../data/use-me.js'
import { useSwitchedOffMap } from '../../../data/use-camera-switches.js'
import { CameraSwitchGroup } from '../CameraSwitchGroup.js'
import { SwitchedOffBadge } from '../SwitchedOffBadge.js'
import { AccessoryDeviceList } from './AccessoryDeviceList.js'
import { DoorbellRingSection } from './DoorbellRingSection.js'
import { PowerSourceRow } from './PowerSourceRow.js'

export interface CameraAccessoryPanelProps {
  readonly deviceId: number
  /** The camera's display name — the picker's subtitle. A host that cannot
   *  name the camera passes what it has; the panel never invents one. */
  readonly cameraName: string
  /**
   * The host gives the panel a DEFINITE height (a device-sheet sized frame): the
   * open detail's card fills it instead of carrying a height of its own, so the
   * host is exactly as tall as the device sheet and no taller.
   */
  readonly fillDetail?: boolean
  /** Close the host, before a page is opened from here: it would open under it otherwise. */
  readonly onLeave: () => void
  /** Told whenever a device's detail opens or closes. A host that stacks other
   *  sections above this panel (the controls sheet's PTZ pad) uses it to give
   *  the detail the whole panel instead of nesting it under them. */
  readonly onDetailOpenChange?: (open: boolean) => void
}

export function CameraAccessoryPanel({
  deviceId,
  cameraName,
  fillDetail = false,
  onLeave,
  onDetailOpenChange,
}: CameraAccessoryPanelProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const isAdmin = useIsAdmin()
  const [editing, setEditing] = useState(false)
  // A device's detail REPLACES the list inside this panel (operator decision
  // 2026-11-13) and Back returns to it. The list stays mounted underneath, so
  // its edit mode and loaded rows are exactly as they were left; closing the
  // hosting panel closes both.
  const [detail, setDetail] = useState<{ readonly id: number; readonly name: string } | null>(null)
  // Back returns to the list, but the card document stays mounted (hidden)
  // so the next device in this panel does not parse the page again. The
  // route sheet is the other owner: opening it drops this one, and opening
  // a device here drops a parked route document. One card at a time.
  const [retained, setRetained] = useState<{ readonly id: number; readonly name: string } | null>(null)
  useEffect(() => {
    return subscribeDeviceCardSession(() => {
      if (deviceCardSession()?.phase === 'open') {
        setDetail(null)
        setRetained(null)
      }
    })
  }, [])
  useDropHiddenDocument(detail === null && retained !== null, () => {
    if (retained !== null) {
      markDeviceEmbed('document-dropped', retained.id)
      resetDeviceEmbedClock()
    }
    setRetained(null)
  })
  const { height: windowHeight } = useWindowDimensions()
  // The person's own value and controls, asked for from the device's page: the sheet the list's edit mode opens.
  const [ownChoiceFor, setOwnChoiceFor] = useState<number | null>(null)
  const openDetails = (row: AccessoryPanelRow): void => {
    const parked = deviceCardSession()
    if (parked?.phase === 'parked') {
      markDeviceEmbed('document-dropped', parked.deviceId)
      resetDeviceEmbedClock()
    }
    dropParkedDeviceCard()
    const next = { id: row.device.id, name: row.label }
    setDetail(next)
    setRetained(next)
  }
  const card = detail ?? retained
  const detailOpen = detail !== null
  useEffect(() => {
    onDetailOpenChange?.(detailOpen)
  }, [detailOpen, onDetailOpenChange])
  // A panel that goes away with its detail open must not leave the host believing it is.
  useEffect(() => () => onDetailOpenChange?.(false), [onDetailOpenChange])
  // The badge's read, for the non-admin only: an admin's switches share the
  // same cache entry (`cameraSwitchesKey`) and reports the fact itself.
  const switchedOffMap = useSwitchedOffMap(isAdmin ? [] : [deviceId], !isAdmin)
  const switchedOff = switchedOffMap[deviceId] ?? []

  return (
    <View style={detail !== null && fillDetail ? styles.fill : styles.panel}>
      {card === null ? null : (
        <View style={detail === null ? styles.parked : fillDetail ? styles.fill : undefined} pointerEvents={detail === null ? 'none' : 'auto'}>
          <DeviceDetailBody
            deviceId={card.id}
            deviceName={card.name}
            active={detail !== null}
            onOwnChoice={() => setOwnChoiceFor(card.id)}
            cardHeight={fillDetail ? undefined : deviceSheetHeight(sheetPresentation(Platform.OS), windowHeight)}
            leading={
              <SheetIconButton
                icon={ChevronLeft}
                label={t('v2.common.back')}
                round
                onPress={() => setDetail(null)}
                testID="accessory-detail-back"
              />
            }
          />
        </View>
      )}
      <View style={detail === null ? styles.sectionHeader : styles.hidden}>
        <Text style={[styles.sectionLabel, { color: colors.foregroundMuted }]}>
          {t('v2.cameraDetail.devices')}
        </Text>
        <Pressable
          onPress={() => {
            hapticTap()
            setEditing((v) => !v)
          }}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={editing ? t('v2.accessoryPanel.done') : t('v2.accessoryPanel.edit')}
          accessibilityState={{ selected: editing }}
          style={[
            styles.editToggle,
            { backgroundColor: editing ? colors.primary : colors.surface },
          ]}
        >
          {editing ? (
            <Check size={16} color={colors.primaryForeground} />
          ) : (
            <Pencil size={16} color={colors.foregroundMuted} />
          )}
        </Pressable>
      </View>
      <AccessoryDeviceList
        deviceId={deviceId}
        cameraName={cameraName}
        editing={editing}
        onOpenDetails={openDetails}
        hidden={detail !== null}
        ownChoiceFor={detail === null ? null : ownChoiceFor}
        onOwnChoiceClose={() => setOwnChoiceFor(null)}
      />
      <View style={detail === null ? styles.panel : styles.hidden}>
      <PowerSourceRow deviceId={deviceId} />

      <DoorbellRingSection key={deviceId} deviceId={deviceId} />

      <CameraSwitchGroup
        deviceId={deviceId}
        onLeave={onLeave}
        switchedOffBadge={
          switchedOff.length > 0 ? (
            <View style={styles.switchedOffRow}>
              <SwitchedOffBadge
                switchedOff={switchedOff}
                accessibilityLabel={t('v2.cameraSwitches.badgeLabel', { count: switchedOff.length })}
              />
            </View>
          ) : undefined
        }
      />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  panel: { gap: SPACING.md },
  fill: { flex: 1 },
  hidden: { display: 'none' },
  parked: { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.xs,
  },
  editToggle: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  switchedOffRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: SPACING.sm },
})
