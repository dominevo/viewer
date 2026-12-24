/**
 * AccessoryDeviceList — the rows of the camera accessory panel, in view or
 * edit mode, with the local operations wired to the store.
 *
 * Reads `useAccessoryPanel` (the composed rows: hub links + local additions,
 * customised) and hosts the two sheets the edit mode opens — the "add"
 * picker and the icon picker — and the remote of a media player's row. Nothing here decides what a row is;
 * `accessory-panel-rows.ts` does, and every write is one reducer in
 * `accessory-prefs.ts`.
 *
 * ## No third surface for the rename
 *
 * It used to open `usePrompt`, whose dialog is a `<Modal>` the ROOT
 * `ConfirmProvider` renders — and two of this panel's three hosts are
 * themselves `<Modal>`s, so on iOS the root view controller could not present
 * it over the sheet it was already presenting: nothing drawn, the awaited
 * promise never settled, the interface stuck (operator, 2026-09-23). The
 * rename is now an inline field in the row (`AccessoryEditRow`), the same
 * mechanism `CamerasManageScreen` uses. The two SHEETS above are unaffected
 * because they render inside this subtree, i.e. inside the presenting modal.
 *
 * The edit mode carries the hint that used to be the prompt's message: the
 * names are local to this app, and an empty field means the hub's name. It
 * draws the same rows from the same answers (planning#1542); leaving view mode
 * unmounts the Row list, and an armed confirmation with it.
 *
 * Loading and empty states are the panel's own: a spinner until the hub's
 * linked list has answered once (a not-yet-known list must never look like
 * an empty one — D315), then the empty sentence, which in edit mode carries
 * the "+" so a camera with nothing linked is exactly where adding starts.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useRouter } from 'expo-router'

import { Plus } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { accentInk, SPACING } from '../../../theme/tokens.js'
import { useHasFeature } from '../../../data/use-me.js'
import { useCanActuate } from '../../../hooks/use-user-scope.js'
import { useHeroRowModels } from '../../../hero/use-hero.js'
import { COMPACT_GLYPH, compactRow } from '../../../device-levels/compact-row.js'
import { DeviceRowList, ROW_LIST_GAP, type LevelListItem } from '../../../device-levels/DeviceRowList.js'
import { useLevelClient } from '../../../device-levels/level-client.js'
import type { RemoteTarget } from '../../../device-levels/row-types.js'
import { useLevelData } from '../../../device-levels/use-level-data.js'
import { rowModelFor } from '../../../hero/hero-view.js'
import { useAccessoryPanel } from '../../../accessories/use-accessory-panel.js'
import type { AccessoryPanelRow } from '../../../accessories/accessory-panel-rows.js'
import type { AccessoryIconKey } from '../../../accessories/accessory-icon-keys.js'
import { useTimelineScale } from '../theater/TimelineScaleProvider.js'
import { RemoteSheet } from '../remote/RemoteSheet.js'
import { AccessoryEditRow } from './AccessoryEditRow.js'
import { AccessoryRow } from './AccessoryRow.js'
import { openAccessory } from './open-accessory.js'
import { AccessoryAddSheet } from './AccessoryAddSheet.js'
import { AccessoryIconSheet } from './AccessoryIconSheet.js'

export interface AccessoryDeviceListProps {
  readonly deviceId: number
  readonly cameraName: string
  readonly editing: boolean
  readonly onOpenDetails?: (row: AccessoryPanelRow) => void
}

interface IconTarget {
  readonly id: number
  readonly label: string
  readonly current: AccessoryIconKey | null
}

export function AccessoryDeviceList({
  deviceId,
  cameraName,
  editing,
  onOpenDetails,
}: AccessoryDeviceListProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors, mode } = useTheme()
  const ui = useTimelineScale()
  const { rows, loading, serverIds, prefs, actions } = useAccessoryPanel(deviceId, editing)
  // ONE request for every row of the list (the hub's hero model, projected).
  const canActuate = useCanActuate()
  const router = useRouter()
  // Both modes draw the hub's Row level, and both fall back to the hero model for a device without a drawable design
  // (yet): view mode as the present row, edit mode as the state under the name. It is asked only for those.
  const levels = useLevelData(rows.map((r) => r.device.id))
  const fallbackIds = rows.filter((r) => levels.stateOf(r.device.id) === 'legacy').map((r) => r.device.id)
  const rowModels = useHeroRowModels(fallbackIds, canActuate)
  // The present row reads its power live beside the model; the edit row has only the model, which may be minutes old:
  // it is read again on entering edit.
  const { connected } = useLevelClient()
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
  const [iconTarget, setIconTarget] = useState<IconTarget | null>(null)

  const pickIcon = useCallback(
    (row: AccessoryPanelRow): void => {
      setIconTarget({
        id: row.device.id,
        label: row.label,
        current: prefs.byId[row.device.id]?.icon ?? null,
      })
    },
    [prefs],
  )

  const addRow = editing ? (
    <Pressable
      onPress={() => setAdding(true)}
      accessibilityRole="button"
      accessibilityLabel={t('v2.accessoryPanel.addAction')}
      testID="device-edit-add"
      style={[compactRow.card, styles.addCard, { borderColor: colors.border, backgroundColor: colors.background }]}
    >
      <View style={[compactRow.tile, { backgroundColor: colors.surfaceHover }]}>
        <Plus size={COMPACT_GLYPH} color={accentInk(mode)} />
      </View>
      <Text style={[compactRow.text, compactRow.name, { color: accentInk(mode) }]} numberOfLines={1}>
        {t('v2.accessoryPanel.addAction')}
      </Text>
    </Pressable>
  ) : null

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
      {iconTarget !== null ? (
        <AccessoryIconSheet
          deviceLabel={iconTarget.label}
          current={iconTarget.current}
          onPick={(key) => actions.setIcon(iconTarget.id, key)}
          onClose={() => setIconTarget(null)}
        />
      ) : null}
      {remote !== null && mayOpenRemote ? (
        <RemoteSheet deviceId={remote.deviceId} deviceName={remote.name} onClose={() => setRemote(null)} />
      ) : null}
    </>
  )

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
      onRename={(target, name) => actions.rename(target.device.id, name)}
      onPickIcon={pickIcon}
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
    openLabel: t('v2.deviceDetail.openFor', { device: row.label }),
    onOpen: () => openAccessory(row, router, onOpenDetails),
  })

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    )
  }

  if (rows.length === 0) {
    return (
      <View style={styles.list}>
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

  return (
    <View style={styles.list}>
      {editing ? (
        <Text style={[styles.editHint, { fontSize: ui.font.xs, color: colors.foregroundSubtle }]}>
          {t('v2.accessoryPanel.renameHint')}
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
        />
      )}
      {addRow}
      {sheets}
    </View>
  )
}

const styles = StyleSheet.create({
  center: { paddingVertical: SPACING.lg, alignItems: 'center' },
  empty: { fontSize: 13, paddingTop: SPACING.md, textAlign: 'center' },
  hint: { fontSize: 11, paddingBottom: SPACING.md, textAlign: 'center' },
  // The edit mode's one sentence, above the rows — left-aligned like the
  // cameras-manage hint it mirrors, not centred like the empty state.
  editHint: { fontSize: 11, lineHeight: 16, paddingBottom: SPACING.xs },
  list: { gap: ROW_LIST_GAP },
  addCard: { borderStyle: 'dashed' },
})
