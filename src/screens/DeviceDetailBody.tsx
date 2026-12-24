/**
 * DeviceDetailBody — what one device's detail IS: a header that names the
 * device by its name alone (no provider chip; reachability is the card's own
 * Offline chip). An info button at the top-right opens those facts. Under the
 * header is the hub's device card (`/embed/device/<id>?host=viewer`, drawn
 * `bare`) in a WebView / iframe.
 *
 * ONE body for every home it has: the `/device/:id` route's sheet
 * ({@link DeviceDetailScreen}) and the Devices panel, where it REPLACES the list
 * (`CameraAccessoryPanel`). A host adds only what is its own: a close button, or
 * a back button before the title.
 *
 * A device whose tile the hub lets an operator choose (planning#1420) has one more header button: it swaps the card
 * for the Tile section in place, with a back button, and the card stays mounted behind it. The button is drawn only
 * once the hub has ANSWERED that it offers a choice: an older hub, a failed read or a viewer account draw nothing.
 */
import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import { SheetHeader, SheetIconButton } from '../components/ui/SheetHeader.js'
import { useDeviceIdentity } from '../data/device-detail-status.js'
import { useIsAdmin } from '../data/use-me.js'
import { DeviceCardEmbed } from '../device-embed/DeviceCardEmbed.js'
import { noteDeviceEmbedTap, resetDeviceEmbedClock } from '../device-embed/device-embed-timing.js'
import { DeviceTileSection } from '../device-tile-choice/DeviceTileSection.js'
import { useTileChoice } from '../device-tile-choice/use-tile-choice.js'
import { ChevronLeft, LayoutGrid } from '../lib/icons.js'
import { SPACING } from '../theme/tokens.js'
import { DeviceInfoButton } from './DeviceInfoButton.js'

export interface DeviceDetailBodyProps {
  readonly deviceId: number
  /** The name the opener already had; the hub's identity wins once it answers. */
  readonly deviceName: string
  /** Present ⇒ a close button in the header. */
  readonly onClose?: () => void
  /** Present ⇒ a back button before the header (the host's own navigation). */
  readonly leading?: React.ReactNode
  /** A fixed card height. Absent ⇒ the card fills the space left by its host. */
  readonly cardHeight?: number
  /** False while the sheet is parked: the card is not on screen. */
  readonly active?: boolean
}

export function DeviceDetailBody({
  deviceId,
  deviceName,
  onClose,
  leading,
  cardHeight,
  active = true,
}: DeviceDetailBodyProps): React.JSX.Element {
  const { t } = useTranslation()
  const device = useDeviceIdentity(deviceId).data
  const name = device?.name ?? (deviceName === '' ? `#${deviceId}` : deviceName)
  // A row press notes the tap first; a cold route (deep link) starts the clock here.
  useEffect(() => {
    noteDeviceEmbedTap(deviceId)
    return () => resetDeviceEmbedClock()
  }, [deviceId])
  const choice = useTileChoice(deviceId, { admin: useIsAdmin() })
  const [tileOpen, setTileOpen] = useState(false)
  useEffect(() => setTileOpen(false), [deviceId])
  // The section is open only over an answer that offers a choice; if that goes, the card is back.
  const tile = tileOpen && choice.kind === 'offered' ? choice.options : null
  return (
    <>
      <View style={styles.headerRow}>
        {tile === null ? (
          leading
        ) : (
          <SheetIconButton icon={ChevronLeft} label={t('v2.common.back')} onPress={() => setTileOpen(false)} testID="device-tile-back" />
        )}
        <View style={styles.headerTitle}>
          <SheetHeader
            title={name}
            actions={
              tile === null ? (
                <>
                  {choice.kind === 'offered' ? (
                    <SheetIconButton icon={LayoutGrid} label={t('v2.deviceTile.open')} onPress={() => setTileOpen(true)} testID="device-tile-open" />
                  ) : null}
                  <DeviceInfoButton deviceId={deviceId} />
                </>
              ) : undefined
            }
            onClose={onClose}
            testID="device-sheet-header"
          />
        </View>
      </View>
      {tile === null ? null : (
        <View style={cardHeight === undefined ? styles.cardFill : { height: cardHeight, marginTop: SPACING.md }}>
          <DeviceTileSection deviceId={deviceId} deviceName={name} options={tile} />
        </View>
      )}
      <View style={tile !== null ? styles.hidden : cardHeight === undefined ? styles.cardFill : { height: cardHeight, marginTop: SPACING.md }}>
        <DeviceCardEmbed deviceId={deviceId} bottomInset={0} active={active && tile === null} />
      </View>
    </>
  )
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  headerTitle: { flex: 1 },
  cardFill: { flex: 1, marginTop: SPACING.md },
  hidden: { display: 'none' },
})
