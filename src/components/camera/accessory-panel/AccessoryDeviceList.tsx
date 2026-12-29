/**
 * AccessoryDeviceList — the rows of the camera accessory panel, in view or
 * edit mode, with the local operations wired to the store.
 *
 * Reads `useAccessoryPanel` (the composed rows: hub links + local additions,
 * customised) and hosts the two sheets the edit mode opens — the "add"
 * picker and one device's sheet — and the remote of a media player's row. Nothing here decides what a row is;
 * `accessory-panel-rows.ts` does, and every write is one reducer in
 * `accessory-prefs.ts`.
 *
 * ## No dialog from the root
 *
 * The rename once opened `usePrompt`, whose dialog is a `<Modal>` the ROOT
 * `ConfirmProvider` renders — and two of this panel's three hosts are
 * themselves `<Modal>`s, so on iOS the root view controller could not present
 * it over the sheet it was already presenting: nothing drawn, the awaited
 * promise never settled, the interface stuck (operator, 2026-09-23). The
 * SHEETS here render inside this subtree, i.e. inside the presenting modal,
 * and the name is a field inside the device's sheet.
 *
 * The edit mode draws the same rows from the same answers (planning#1542);
 * leaving view mode unmounts the Row list, and an armed confirmation with it.
 * A person's own value and controls (planning#1543) go to the hub with every
 * read and command of the row.
 *
 * Loading and empty states are the panel's own: a spinner until the hub's
 * linked list has answered once (a not-yet-known list must never look like
 * an empty one — D315), then the empty sentence, which in edit mode carries
 * the "+" so a camera with nothing linked is exactly where adding starts.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useRouter } from 'expo-router'
import type { HeroRowModel } from '@dominevo/types'

import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING } from '../../../theme/tokens.js'
import { useHasFeature } from '../../../data/use-me.js'
import { useCanActuate } from '../../../hooks/use-user-scope.js'
import { useHeroRowModels } from '../../../hero/use-hero.js'
import { DeviceRowList, ROW_LIST_GAP, type LevelListItem } from '../../../device-levels/DeviceRowList.js'
import { useLevelClient } from '../../../device-levels/level-client.js'
import { rowDensity, type RowDensity } from '../../../device-levels/row-layout.js'
import type { RemoteTarget } from '../../../device-levels/row-types.js'
import type { OwnChoices } from '../../../device-levels/stand-in.js'
import { useLevelData } from '../../../device-levels/use-level-data.js'
import { rowControls } from '../../../hero/HeroRowBody.js'
import { rowModelFor } from '../../../hero/hero-view.js'
import { useAccessoryPanel } from '../../../accessories/use-accessory-panel.js'
import type { AccessoryPanelRow } from '../../../accessories/accessory-panel-rows.js'
import type { AccessoryCustomisation } from '../../../accessories/accessory-prefs.js'
import { pickAccessoryControl } from '../../accessory-controls/control-registry.js'
import { useTimelineScale } from '../theater/TimelineScaleProvider.js'
import { RemoteSheet } from '../../remote/RemoteSheet.js'
import { AccessoryEditRow } from './AccessoryEditRow.js'
import { AccessoryRow } from '../../accessory-controls/AccessoryRow.js'
import { openAccessory } from '../../accessory-controls/open-accessory.js'
import { AccessoryAddCard } from './AccessoryAddCard.js'
import { AccessoryAddSheet } from './AccessoryAddSheet.js'
import { AccessoryDeviceSheet } from './AccessoryDeviceSheet.js'

export interface AccessoryDeviceListProps {
  readonly deviceId: number
  readonly cameraName: string
  readonly editing: boolean
  readonly onOpenDetails?: (row: AccessoryPanelRow) => void
  /** The rows are not on screen (a device's page is): only the sheets are drawn. */
  readonly hidden?: boolean
  /** The device whose sheet is asked for from its own page, outside edit mode. */
  readonly ownChoiceFor?: number | null
  readonly onOwnChoiceClose?: () => void
}

const NOTHING_CHOSEN: AccessoryCustomisation = {}

/** The own choices of a document, by device. */
export function choicesIn(byId: Readonly<Record<number, AccessoryCustomisation>>): OwnChoices {
  return new Map(Object.entries(byId).flatMap(([id, own]) => (own.choice === undefined ? [] : [[Number(id), own.choice] as const])))
}

/** The present row (a device without the hub's design) has a command: its model's, or the one its features give it. */
function hasPresentCommand(row: AccessoryPanelRow, model: HeroRowModel | null): boolean {
  return pickAccessoryControl(row.device).kind !== 'none' || (model !== null && rowControls(model).length > 0)
}

export function AccessoryDeviceList({
  deviceId,
  cameraName,
  editing,
  onOpenDetails,
  hidden = false,
  ownChoiceFor = null,
  onOwnChoiceClose,
}: AccessoryDeviceListProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const ui = useTimelineScale()
  const { rows, loading, serverIds, prefs, actions } = useAccessoryPanel(deviceId, editing)
  // ONE request for every row of the list (the hub's hero model, projected).
  const canActuate = useCanActuate()
  const router = useRouter()
  // Both modes draw the hub's Row level, and both fall back to the hero model for a device without a drawable design
  // (yet): view mode as the present row, edit mode as the state under the name. It is asked only for those.
  const choices = useMemo(() => choicesIn(prefs.byId), [prefs.byId])
  const levels = useLevelData(rows.map((r) => r.device.id), choices)
  const fallbackIds = rows.filter((r) => levels.stateOf(r.device.id) === 'legacy').map((r) => r.device.id)
  const rowModels = useHeroRowModels(fallbackIds, canActuate)
  // The present row reads its power live beside the model; the edit row has only the model, which may be minutes old:
  // it is read again on entering edit.
  const { connected, connecting } = useLevelClient()
  const { refetch: rereadModels } = rowModels
  const rereads = editing && connected && fallbackIds.length > 0
  useEffect(() => {
    if (rereads) void rereadModels({ cancelRefetch: false })
  }, [rereads, rereadModels])
  // Edit unmounts the Row list and Done mounts it again: it comes back at the width it had, drawn at once, so the
  // sheet around it never sees an empty list for a frame (and keeps its scroll offset).
  const rowListWidth = useRef<number | null>(null)
  // The remote of a media player opens here, over the list, for a person who may operate devices and holds the
  // remote feature: the same two gates as the present row's own Remote button.
  const mayOpenRemote = useHasFeature('device.remote') && canActuate
  const [remote, setRemote] = useState<RemoteTarget | null>(null)
  const [adding, setAdding] = useState(false)
  // The device whose sheet is open, and how the list draws its rows: the sheet previews the row the same way.
  const [sheet, setSheet] = useState<{ readonly id: number; readonly density: RowDensity } | null>(null)
  // How the rows were drawn when one opened its page, for a sheet asked for from there.
  const [detailDensity, setDetailDensity] = useState<RowDensity>('compact')
  // Leaving edit mode, or a device that left the list, takes its sheet away.
  const wanted = ownChoiceFor !== null ? { id: ownChoiceFor, density: detailDensity } : editing ? sheet : null
  const opened = wanted === null ? undefined : rows.find((r) => r.device.id === wanted.id)

  const addRow = editing ? <AccessoryAddCard onPress={() => setAdding(true)} /> : null

  const renderEditRow = (row: AccessoryPanelRow, index: number): React.JSX.Element => (
    <AccessoryEditRow
      key={row.device.id}
      row={row}
      data={levels}
      // The model still held after a failed read is minutes old: the edit row has no live reading beside it, so it claims none.
      model={rowModels.isError ? null : rowModelFor(rowModels.data?.byId, row.device.id)}
      modelPending={rowModels.isPending}
      customIcon={prefs.byId[row.device.id]?.icon ?? null}
      first={index === 0}
      last={index === rows.length - 1}
      onOpen={(target) => setSheet({ id: target.device.id, density: rowDensity(rowListWidth.current) ?? 'compact' })}
      onMove={(target, delta) => actions.move(target.device.id, delta)}
      onToggleHidden={(target) => actions.setHidden(target.device.id, !target.hidden)}
      onRemove={(target) => actions.remove(target.device.id)}
    />
  )

  const renderFallback = (item: LevelListItem): React.ReactNode => {
    const row = rows.find((r) => r.device.id === item.deviceId)
    return row === undefined ? null : (
      <AccessoryRow
        row={row}
        onOpenDetails={onOpenDetails}
        model={rowModelFor(rowModels.data?.byId, row.device.id)}
        customIcon={prefs.byId[row.device.id]?.icon ?? null}
        // With no connection there is nobody to take a command.
        noControls={prefs.byId[row.device.id]?.noControls === true || !(connected || connecting)}
      />
    )
  }

  const itemOf = (row: AccessoryPanelRow): LevelListItem => ({
    deviceId: row.device.id,
    name: row.label,
    online: row.device.online,
    customIcon: prefs.byId[row.device.id]?.icon ?? null,
    badges: [
      row.origin === 'local' ? t('v2.accessoryPanel.localBadge') : null,
      row.hidden ? t('v2.accessoryPanel.hiddenBadge') : null,
    ].filter((badge): badge is string => badge !== null),
    noControls: prefs.byId[row.device.id]?.noControls,
    openLabel: t('v2.deviceDetail.openFor', { device: row.label }),
    onOpen: () => {
      setDetailDensity(rowDensity(rowListWidth.current) ?? 'compact')
      openAccessory(row, router, onOpenDetails)
    },
  })

  const sheets = (
    <>
      {adding ? (
        <AccessoryAddSheet
          deviceId={deviceId}
          cameraName={cameraName}
          serverIds={serverIds}
          added={prefs.added}
          onSave={actions.setAdditions}
          onClose={() => setAdding(false)}
        />
      ) : null}
      {opened !== undefined && wanted !== null ? (
        <AccessoryDeviceSheet
          row={opened}
          own={prefs.byId[opened.device.id] ?? NOTHING_CHOSEN}
          item={itemOf(opened)}
          data={levels}
          density={wanted.density}
          renderFallback={renderFallback}
          canActuate={canActuate}
          presentCommands={hasPresentCommand(opened, rowModelFor(rowModels.data?.byId, opened.device.id))}
          actions={actions}
          onClose={() => {
            setSheet(null)
            onOwnChoiceClose?.()
          }}
        />
      ) : null}
      {remote !== null && mayOpenRemote ? (
        <RemoteSheet deviceId={remote.deviceId} deviceName={remote.name} onClose={() => setRemote(null)} />
      ) : null}
    </>
  )

  if (loading) {
    return (
      <View style={hidden ? styles.hidden : styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    )
  }

  if (rows.length === 0) {
    return (
      <View style={hidden ? styles.hidden : styles.list}>
        <Text style={[styles.empty, { fontSize: ui.font.sm, color: colors.foregroundSubtle }]}>
          {t('v2.cameraDetail.devicesEmpty')}
        </Text>
        {editing ? null : (
          <Text style={[styles.hint, { fontSize: ui.font.xs, color: colors.foregroundSubtle }]}>
            {t('v2.accessoryPanel.emptyHint')}
          </Text>
        )}
        {addRow}
        {sheets}
      </View>
    )
  }

  // A sheet is drawn beside the rows, never inside them: hidden rows would hide it too.
  return (
    <>
    <View style={hidden ? styles.hidden : styles.list}>
      {editing ? (
        <Text style={[styles.editHint, { fontSize: ui.font.xs, color: colors.foregroundSubtle }]}>
          {t('v2.accessoryPanel.customiseHint')}
        </Text>
      ) : null}
      {editing ? (
        rows.map(renderEditRow)
      ) : (
        <DeviceRowList
          items={rows.map((row): LevelListItem => itemOf(row))}
          data={levels}
          widthMemory={rowListWidth}
          onOpenRemote={mayOpenRemote ? setRemote : undefined}
          renderFallback={renderFallback}
          fallbackPending={connected && rowModels.isPending}
        />
      )}
      {addRow}
    </View>
    {sheets}
    </>
  )
}

const styles = StyleSheet.create({
  hidden: { display: 'none' },
  center: { paddingVertical: SPACING.lg, alignItems: 'center' },
  empty: { fontSize: 13, paddingTop: SPACING.md, textAlign: 'center' },
  hint: { fontSize: 11, paddingBottom: SPACING.md, textAlign: 'center' },
  // The edit mode's one sentence, above the rows — left-aligned like the
  // cameras-manage hint it mirrors, not centred like the empty state.
  editHint: { fontSize: 11, lineHeight: 16, paddingBottom: SPACING.xs },
  list: { gap: ROW_LIST_GAP },
})
