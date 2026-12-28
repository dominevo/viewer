/**
 * DeviceDetailBody — what one device's detail IS: a header that names the
 * device by its name alone (no provider chip; reachability is the card's own
 * Offline chip). An info button at the top-right opens those facts. Under the
 * header is the app's own page for the kinds the hub's model describes in full
 * (`DevicePage`), and for every other kind the hub's device card
 * (`/embed/device/<id>?host=viewer`, drawn `bare`) in a WebView / iframe. The
 * choice is `useDetailKind`'s alone; until the hub has said what the device is,
 * placeholders are drawn, never one of the two looks.
 *
 * ONE body for every home it has: the `/device/:id` route's sheet
 * ({@link DeviceDetailScreen}) and the Devices panel, where it REPLACES the list
 * (`CameraAccessoryPanel`). A host adds only what is its own: a close button, or
 * a back button before the title.
 *
 * A device whose tile the hub lets an operator choose (planning#1420) has one more header button: it swaps the card
 * for the Tile section in place, with a back button, and the card stays mounted behind it. The button is drawn only
 * once the hub has ANSWERED that it offers a choice: an older hub, a failed read or a viewer account draw nothing.
 *
 * A page may open another device in its own place, a part of a container or the machine a workload runs on
 * (planning#1422): the same body then shows that one, with a back button, and the host's own opening does not change.
 */
import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import { SHEET_ANIMATION_MS } from '../components/ui/SheetModal.js'
import { SheetHeader, SheetIconButton } from '../components/ui/SheetHeader.js'
import { useDeviceIdentity } from '../data/device-detail-status.js'
import { useIsAdmin } from '../data/use-me.js'
import { DeviceCardEmbed } from '../device-embed/DeviceCardEmbed.js'
import { deviceCardSession, subscribeDeviceCardSession } from '../device-embed/device-card-session.js'
import { noteDeviceEmbedTap, resetDeviceEmbedClock } from '../device-embed/device-embed-timing.js'
import { ConsumablesPage } from '../device-page/ConsumablesPage.js'
import { HistoryPage } from '../device-page/history/HistoryPage.js'
import { DevicePage, type DeviceSubpage } from '../device-page/DevicePage.js'
import { PagePlaceholder } from '../device-page/PagePlaceholder.js'
import { PowerPage } from '../device-page/PowerPage.js'
import { useDetailKind } from '../device-page/use-detail-kind.js'
import { DeviceTileSection } from '../device-tile-choice/DeviceTileSection.js'
import { useTileChoice } from '../device-tile-choice/use-tile-choice.js'
import { deviceTone } from '../hero/device-tone.js'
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
  /** Opens the person's own value and controls for this device's row; absent where the opener has no row. */
  readonly onOwnChoice?: () => void
}

/** False once a detail has been off screen for as long as it takes to slide away: nothing of the app's own page is kept. */
function useOnScreen(active: boolean): boolean {
  const [gone, setGone] = useState(!active)
  useEffect(() => {
    if (active) {
      setGone(false)
      return undefined
    }
    const slidAway = setTimeout(() => setGone(true), SHEET_ANIMATION_MS)
    return () => clearTimeout(slidAway)
  }, [active])
  return active || !gone
}

const SUBPAGE_TITLE_KEYS = {
  history: 'v2.devicePage.history.title',
  power: 'v2.powerSource.title',
  consumables: 'v2.devicePage.consumables',
} as const satisfies Record<DeviceSubpage, string>

interface OpenedDevice {
  readonly deviceId: number
  readonly name: string
}

/** The devices opened one from the other, the one on screen last; a device already on the way is gone back to. */
function openedFrom(trail: readonly OpenedDevice[], root: number, next: OpenedDevice): readonly OpenedDevice[] {
  if (next.deviceId === root) return []
  const at = trail.findIndex(({ deviceId }) => deviceId === next.deviceId)
  return at >= 0 ? trail.slice(0, at + 1) : [...trail, next]
}

export function DeviceDetailBody({ active = true, ...host }: DeviceDetailBodyProps): React.JSX.Element {
  const { t } = useTranslation()
  const { deviceId: root } = host
  const [trail, setTrail] = useState<{ readonly root: number; readonly devices: readonly OpenedDevice[] }>({ root, devices: [] })
  // A new opening starts at the device it was asked for.
  const [wasActive, setWasActive] = useState(active)
  if (wasActive !== active) {
    setWasActive(active)
    if (active) setTrail({ root, devices: [] })
  }
  // Nor does a device that comes back after another one bring the part that was open on it.
  if (trail.root !== root) setTrail({ root, devices: [] })
  useEffect(() => {
    if (!active) return undefined
    return subscribeDeviceCardSession(() => {
      const session = deviceCardSession()
      if (session?.phase === 'open' && session.deviceId === root) setTrail({ root, devices: [] })
    })
  }, [active, root])
  const devices = trail.root === root ? trail.devices : []
  const shown = devices[devices.length - 1]
  const openDevice = (deviceId: number, name: string): void => setTrail({ root, devices: openedFrom(devices, root, { deviceId, name }) })
  if (shown === undefined) return <DetailBody {...host} active={active} onOpenDevice={openDevice} />
  return (
    <DetailBody
      {...host}
      deviceId={shown.deviceId}
      deviceName={shown.name}
      active={active}
      leading={<SheetIconButton round icon={ChevronLeft} label={t('v2.common.back')} onPress={() => setTrail({ root, devices: devices.slice(0, -1) })} testID="device-part-back" />}
      // The row in the list is the first device's.
      onOwnChoice={undefined}
      onOpenDevice={openDevice}
    />
  )
}

interface DetailBodyProps extends DeviceDetailBodyProps {
  readonly active: boolean
  readonly onOpenDevice: (deviceId: number, name: string) => void
}

function DetailBody({ deviceId, deviceName, onClose, leading, cardHeight, active, onOwnChoice, onOpenDevice }: DetailBodyProps): React.JSX.Element {
  const { t } = useTranslation()
  const device = useDeviceIdentity(deviceId, active).data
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
  const detail = useDetailKind(deviceId, active)
  const [opened, setOpened] = useState<{ readonly deviceId: number; readonly page: DeviceSubpage } | null>(null)
  // A new opening starts at the device's own page, so a link's question is asked there at once, never after a later Back.
  const [wasActive, setWasActive] = useState(active)
  if (wasActive !== active) {
    setWasActive(active)
    if (active) {
      setOpened(null)
      setTileOpen(false)
    }
  }
  useEffect(() => {
    if (!active) return undefined
    return subscribeDeviceCardSession(() => {
      const session = deviceCardSession()
      if (session?.phase !== 'open' || session.deviceId !== deviceId) return
      setOpened(null)
      setTileOpen(false)
    })
  }, [active, deviceId])
  const onScreen = useOnScreen(active)
  const subpage = opened?.deviceId === deviceId ? opened.page : null
  // A page is open only while the model still has the part it draws.
  const model = detail.kind === 'native' ? detail.model : null
  const consumables = model?.consumables ?? null
  const open = subpage === null || model === null || (subpage === 'power' && model.powerSupply === null) || (subpage === 'consumables' && consumables === null) ? null : subpage
  // The web document stays mounted while the next device is being asked for: the panel keeps it warm between devices.
  const [decided, setDecided] = useState<'web' | 'native' | null>(null)
  if (detail.kind !== 'pending' && decided !== detail.kind) setDecided(detail.kind)
  const back = tile !== null ? () => setTileOpen(false) : open !== null ? () => setOpened(null) : null
  const place = cardHeight === undefined ? styles.cardFill : { height: cardHeight, marginTop: SPACING.md }
  return (
    <>
      <View style={styles.headerRow}>
        {back === null ? (
          leading
        ) : (
          <SheetIconButton round icon={ChevronLeft} label={t('v2.common.back')} onPress={back} testID={tile !== null ? 'device-tile-back' : 'device-subpage-back'} />
        )}
        <View style={styles.headerTitle}>
          <SheetHeader
            title={open === null ? name : t(SUBPAGE_TITLE_KEYS[open])}
            actions={
              back === null ? (
                <>
                  {choice.kind === 'offered' ? (
                    <SheetIconButton icon={LayoutGrid} label={t('v2.deviceTile.open')} onPress={() => setTileOpen(true)} testID="device-tile-open" />
                  ) : null}
                  <DeviceInfoButton deviceId={deviceId} round={onClose === undefined} active={active} />
                </>
              ) : undefined
            }
            onClose={onClose}
            testID="device-sheet-header"
          />
        </View>
      </View>
      {tile === null ? null : (
        <View style={place}>
          <DeviceTileSection deviceId={deviceId} deviceName={name} options={tile} />
        </View>
      )}
      {detail.kind === 'web' || !onScreen ? null : (
        <View style={tile !== null ? styles.hidden : place}>
          {model === null ? <PagePlaceholder /> : null}
          {model !== null && open === null ? (
            <DevicePage key={deviceId} deviceId={deviceId} deviceName={name} model={model} active={active && tile === null} onOpen={(page) => setOpened({ deviceId, page })} onOpenDevice={onOpenDevice} onOwnChoice={onOwnChoice} />
          ) : null}
          {model !== null && open === 'history' ? <HistoryPage key={deviceId} deviceId={deviceId} tone={deviceTone(model.look.tone, true)} runs={model.rows.some((row) => row.id === 'cycle')} /> : null}
          {model !== null && open === 'power' ? <PowerPage key={deviceId} deviceId={deviceId} mayAct={!model.gated.includes('power-supply')} /> : null}
          {consumables !== null && open === 'consumables' ? <ConsumablesPage key={deviceId} deviceId={deviceId} consumables={consumables} /> : null}
        </View>
      )}
      {detail.kind === 'web' || (detail.kind === 'pending' && decided === 'web') ? (
        <View style={tile !== null || detail.kind === 'pending' ? styles.hidden : place}>
          <DeviceCardEmbed deviceId={deviceId} bottomInset={0} active={active && tile === null && detail.kind === 'web'} />
        </View>
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  headerTitle: { flex: 1 },
  cardFill: { flex: 1, marginTop: SPACING.md },
  hidden: { display: 'none' },
})
