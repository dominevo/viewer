/**
 * AccessoryDeviceSheet — one device of the camera's list, as this person wants it there (planning#1543): the row as it
 * will be drawn, then its name, its icon, the value it shows and the commands it has. Everything here is this person's
 * own, for this camera, and applies at once: each pick is one reducer of `accessory-prefs.ts`, and Automatic undoes it.
 *
 * Value and Controls are drawn only when the hub answered that there is something to choose; while it has not, or for a
 * hub that cannot say, the sheet is the name and the icon.
 *
 * It is one modal with pages, and the icon picker opens inside it: the list's hosts are modals themselves, and on iOS
 * only the window in front can present another. For the same reason the name is a field in its row, never a dialog.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import type { AccessoryPanelRow } from '../../../accessories/accessory-panel-rows.js'
import type { AccessoryCustomisation } from '../../../accessories/accessory-prefs.js'
import type { AccessoryPanelActions } from '../../../accessories/use-accessory-panel.js'
import type { LevelListItem } from '../../../device-levels/DeviceRowList.js'
import { compactHoldsStepper, type RowDensity } from '../../../device-levels/row-layout.js'
import { resolveRow } from '../../../device-levels/row-resolve.js'
import type { LevelData } from '../../../device-levels/use-level-data.js'
import {
  automaticValueText,
  controlsView,
  pickedValue,
  toggledControls,
  valueRows,
  type ControlsView,
  type OwnChoice,
  type RowRoom,
} from '../../../device-tile-choice/own-choice-model.js'
import { useOwnTileChoice } from '../../../device-tile-choice/use-tile-choice.js'
import { hapticTap } from '../../../lib/haptics.js'
import { ChevronLeft } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { KeyboardAwareScrollView } from '../../ui/KeyboardInset.js'
import { Row } from '../../ui/Row.js'
import { Section } from '../../ui/Section.js'
import { SheetHeader, SheetIconButton } from '../../ui/SheetHeader.js'
import { SheetModal } from '../../ui/SheetModal.js'
import { AccessoryIconSheet } from './AccessoryIconSheet.js'
import { AccessoryRowPreview } from './AccessoryRowPreview.js'

export interface AccessoryDeviceSheetProps {
  readonly row: AccessoryPanelRow
  /** What this person already chose for the device. */
  readonly own: AccessoryCustomisation
  /** The device as the list draws it, for the preview. */
  readonly item: LevelListItem
  readonly data: LevelData
  readonly density: RowDensity
  readonly renderFallback: (item: LevelListItem) => React.ReactNode
  /** This person may command devices; one who only watches is offered no controls. */
  readonly canActuate: boolean
  /** The present row (no hub design) has a command. */
  readonly presentCommands: boolean
  readonly actions: Pick<AccessoryPanelActions, 'rename' | 'setIcon' | 'setValue' | 'setControls'>
  readonly onClose: () => void
}

type Page = 'device' | 'value' | 'controls'

/** What the drawn row can hold. A present row (no hub design) draws its own controls whatever is chosen. */
function roomOf(data: LevelData, deviceId: number, density: RowDensity, presentCommands: boolean, own: AccessoryCustomisation, canActuate: boolean): RowRoom {
  const drawn = data.rowOf(deviceId)
  const ready = data.stateOf(deviceId) === 'ready' && drawn !== null
  const view = ready ? resolveRow(drawn.spec, drawn.data) : null
  const has = view === null ? presentCommands : view.actions.length > 0 || view.stepper !== null
  return {
    fixedControls: view === null || view.fromUnits,
    stepper: view !== null && (density === 'regular' || compactHoldsStepper(view.actions)),
    commands: canActuate && (has || own.noControls === true),
  }
}

export function AccessoryDeviceSheet({
  row,
  own,
  item,
  data,
  density,
  renderFallback,
  canActuate,
  presentCommands,
  actions,
  onClose,
}: AccessoryDeviceSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { id } = row.device
  const [page, setPage] = useState<Page>('device')
  const [pickingIcon, setPickingIcon] = useState(false)
  const choice = useOwnTileChoice(id)
  const options = choice.kind === 'offered' ? choice.options : null
  const mine: OwnChoice = { choice: own.choice, noControls: own.noControls === true }
  const state = data.stateOf(id)
  const room = roomOf(data, id, density, presentCommands, own, canActuate)
  // Only the hub's own Row draws a chosen value.
  const values = options === null || state !== 'ready' ? null : valueRows(options, mine)
  const controls = options === null || state === 'pending' ? null : controlsView(options, mine, room)
  // A page whose choice is no longer offered is not left open empty.
  const shown: Page = (page === 'value' && values === null) || (page === 'controls' && controls === null) ? 'device' : page

  const automatic = t('v2.deviceTile.automatic')
  const none = t('v2.deviceTile.none')
  const controlsSummary = (view: ControlsView): string => {
    if (view.mode === 'automatic') return automatic
    if (view.mode === 'none') return none
    return view.rows.filter((r) => r.ticked).map((r) => r.label).join(', ')
  }
  const title = shown === 'device' ? row.label : t(shown === 'value' ? 'v2.accessoryPanel.value' : 'v2.accessoryPanel.controls')
  const note = {
    device: t('v2.accessoryPanel.onlyYou'),
    value: t('v2.accessoryPanel.valueNote'),
    controls: t('v2.accessoryPanel.controlsNote'),
  }[shown]
  const tap = (act: () => void) => (): void => {
    hapticTap()
    act()
  }

  const devicePage = (
    <>
      <AccessoryRowPreview item={item} data={data} density={density} renderFallback={renderFallback} />
      <Section sunken>
        <NameRow row={row} onRename={actions.rename} />
        <Row
          label={t('v2.accessoryPanel.iconRow')}
          value={own.icon === undefined ? t('v2.accessoryPanel.iconAutomatic') : t('v2.accessoryPanel.iconOwn')}
          onPress={tap(() => setPickingIcon(true))}
          last
          testID="device-sheet-icon"
        />
      </Section>
      {values === null && controls === null ? null : (
        <Section sunken>
          {values === null ? null : (
            <Row
              label={t('v2.accessoryPanel.value')}
              value={values.find((v) => v.chosen)?.label ?? automatic}
              onPress={tap(() => setPage('value'))}
              last={controls === null}
              testID="device-sheet-value"
            />
          )}
          {controls === null ? null : (
            <Row
              label={t('v2.accessoryPanel.controls')}
              value={controlsSummary(controls)}
              onPress={tap(() => setPage('controls'))}
              last
              testID="device-sheet-controls"
            />
          )}
        </Section>
      )}
    </>
  )

  const valuePage = options === null || values === null ? null : (
    <Section sunken>
      <View accessibilityRole="radiogroup">
        {values.map((value, index) => (
          <Row
            key={value.key ?? 'automatic'}
            label={value.label ?? automatic}
            value={value.key === null ? (automaticValueText(options) ?? t('v2.accessoryPanel.stateValue')) : (value.display ?? undefined)}
            checked={value.chosen}
            onPress={tap(() => {
              const picked = pickedValue(options, mine, value.key)
              if (picked !== undefined) actions.setValue(id, picked)
            })}
            last={index === values.length - 1}
            testID={`device-sheet-value-${value.key ?? 'automatic'}`}
          />
        ))}
      </View>
    </Section>
  )

  // Where one control at most can be on the row the list is a single choice; else every row of it can be ticked.
  const several = controls?.single === false
  const controlsPage = options === null || controls === null ? null : (
    <Section sunken>
      <View accessibilityRole={several ? undefined : 'radiogroup'}>
        <Row
          label={automatic}
          checked={controls.mode === 'automatic'}
          multiple={several}
          onPress={tap(() => actions.setControls(id, { kind: 'automatic' }))}
          testID="device-sheet-control-automatic"
        />
        {controls.rows.map((control) => (
          <Row
            key={control.id}
            label={control.label}
            checked={control.ticked}
            multiple={several}
            onPress={tap(() => {
              const pick = toggledControls(options, mine, room, control.id)
              if (pick !== null) actions.setControls(id, pick)
            })}
            testID={`device-sheet-control-${control.id}`}
          />
        ))}
        <Row
          label={none}
          checked={controls.mode === 'none'}
          multiple={several}
          onPress={tap(() => actions.setControls(id, { kind: 'none' }))}
          last
          testID="device-sheet-control-none"
        />
      </View>
    </Section>
  )
  const back = shown === 'device' ? onClose : (): void => setPage('device')

  return (
    <SheetModal
      visible
      onClose={onClose}
      onBack={back}
      scrimColor={colors.scrim}
      backdropLabel={t('v2.common.close')}
      dialogLabel={title}
      testID="device-sheet"
      sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]}
    >
      <SheetHeader
        title={title}
        leading={
          <SheetIconButton
            icon={ChevronLeft}
            round
            label={shown === 'device' ? t('v2.common.close') : t('v2.common.back')}
            onPress={back}
            testID="device-sheet-back"
          />
        }
      />
      <KeyboardAwareScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {shown === 'device' ? devicePage : shown === 'value' ? valuePage : controlsPage}
        <Text style={[styles.note, { color: colors.foregroundSubtle }]}>{note}</Text>
      </KeyboardAwareScrollView>
      {pickingIcon ? (
        <AccessoryIconSheet
          deviceLabel={row.label}
          current={own.icon ?? null}
          onPick={(key) => actions.setIcon(id, key)}
          onClose={() => setPickingIcon(false)}
        />
      ) : null}
    </SheetModal>
  )
}

interface NameRowProps {
  readonly row: AccessoryPanelRow
  readonly onRename: (id: number, name: string) => void
}

/** The name as a row that becomes a field when tapped. An empty field goes back to the hub's name. */
function NameRow({ row, onRename }: NameRowProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { id } = row.device
  // `null` = not being typed: the row shows the label, whoever changes it.
  const [draft, setDraft] = useState<string | null>(null)
  const pending = useRef<string | null>(null)
  const commit = useCallback((): void => {
    const typed = pending.current
    pending.current = null
    setDraft(null)
    if (typed !== null) onRename(id, typed)
  }, [id, onRename])
  const latest = useRef(onRename)
  useEffect(() => {
    latest.current = onRename
  }, [onRename])
  // Closing the sheet while typing may never blur the field: what was typed is kept, as leaving the field keeps it.
  useEffect(
    () => () => {
      if (pending.current !== null) latest.current(id, pending.current)
    },
    [id],
  )

  const label = t('v2.accessoryPanel.name')
  if (draft === null) return <Row label={label} value={row.label} onPress={() => setDraft(row.label)} testID="device-sheet-name" />
  return (
    <Row
      label={label}
      footnote={t('v2.accessoryPanel.renameHint')}
      right={
        <TextInput
          value={draft}
          onChangeText={(text) => {
            pending.current = text
            setDraft(text)
          }}
          onBlur={commit}
          onSubmitEditing={commit}
          autoFocus
          selectTextOnFocus
          returnKeyType="done"
          placeholder={row.device.name}
          placeholderTextColor={colors.foregroundSubtle}
          accessibilityLabel={t('v2.accessoryPanel.rename', { device: row.label })}
          testID="device-sheet-name-field"
          style={[styles.field, { color: colors.foreground }]}
        />
      }
    />
  )
}

const styles = StyleSheet.create({
  sheet: { maxHeight: '88%', paddingHorizontal: SPACING.xl, paddingTop: SPACING.xl },
  body: { gap: SPACING.lg, paddingTop: SPACING.sm },
  note: { fontSize: TYPOGRAPHY.size.sm, lineHeight: 16, paddingHorizontal: SPACING.sm },
  // The row's own height: the field takes the label's place in it, it does not grow it.
  field: { flex: 2, minWidth: 0, padding: 0, textAlign: 'right', fontSize: TYPOGRAPHY.size.md },
})
