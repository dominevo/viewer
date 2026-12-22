/**
 * The Devices grid editor (planning#1431): name, family, density, the preview, and the selected cell's device, label,
 * width and Remove. The edits live in a local draft; Save sends the whole preset with the version it was read at.
 * A change of family or density that leaves cells that no longer fit names them and asks first.
 */
import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { ScreenHeader, type HeaderAction } from '../../components/ScreenHeader.js'
import { DeviceValueSheet } from '../../components/device-value-picker/DeviceValueSheet.js'
import { Button } from '../../components/ui/Button.js'
import { useConfirm } from '../../components/ui/confirm.js'
import { KitScreenScroll } from '../../components/ui/KitScreenScroll.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { SegmentedControl } from '../../components/ui/SegmentedControl.js'
import { TextField } from '../../components/ui/TextField.js'
import { useRegisterUnsavedChanges } from '../../hooks/unsaved-changes-guard.js'
import { useLeaveGuard } from '../../hooks/use-leave-guard.js'
import { Check } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import {
  canWiden,
  cellStartingAt,
  changeLayout,
  deviceIdsOf,
  draftOf,
  gridShapeOf,
  isDirty,
  NEW_DRAFT,
  placeDevice,
  removeCell,
  replaceDevice,
  saveBlocker,
  setLabel,
  setName,
  setSpan,
  shownName,
  toInput,
  type PlaceResult,
} from './grid-preset-model.js'
import { GRID_PRESET_LABEL_MAX, GRID_PRESET_NAME_MAX } from './grid-preset-rules.js'
import { outcomeOf, refusalOutcome, type RefusalOutcome } from './grid-preset-refusals.js'
import type { GridPreset, GridPresetDensity, GridPresetDraft, GridPresetFamily } from './grid-preset-types.js'
import { GridPreview } from './GridPreview.js'
import { useGridTiles, useReloadGridPreset, useSaveGridPreset } from './use-grid-presets.js'

const FAMILIES: readonly GridPresetFamily[] = ['medium', 'large']
const DENSITIES: readonly GridPresetDensity[] = ['compact', 'extended']

type Problem = RefusalOutcome | { readonly kind: 'error' }

export interface GridPresetEditorProps {
  /** The preset being edited; `null` creates a new one. */
  readonly initial: GridPreset | null
  /** Back to the list, after a save or a cancel. */
  readonly onClose: () => void
}

export function GridPresetEditor({ initial, onClose }: GridPresetEditorProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const confirm = useConfirm()
  const save = useSaveGridPreset()
  const reload = useReloadGridPreset()
  const [stored, setStored] = useState<GridPreset | null>(initial)
  const [saved, setSaved] = useState<GridPresetDraft>(() => (initial === null ? NEW_DRAFT : draftOf(initial)))
  const [draft, setDraft] = useState<GridPresetDraft>(saved)
  const [selected, setSelected] = useState<number | null>(null)
  const [picking, setPicking] = useState<number | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const tiles = useGridTiles(deviceIdsOf(draft))

  const dirty = isDirty(draft, saved)
  const blocker = saveBlocker(draft)
  useRegisterUnsavedChanges(dirty)
  const leave = useLeaveGuard(dirty, () =>
    confirm({
      title: t('v2.gridPresets.editor.discardTitle'),
      message: t('v2.gridPresets.editor.discardMessage'),
      confirmLabel: t('v2.gridPresets.editor.discardConfirm'),
      destructive: true,
    }),
  )

  const selectedCell = selected === null ? undefined : cellStartingAt(draft.cells, selected)
  const nameOf = (deviceId: number): string => tiles.get(deviceId)?.name ?? t('v2.gridPresets.editor.unknownDevice')
  const shape = gridShapeOf(draft.family, draft.density)

  const submit = async (): Promise<void> => {
    if (blocker !== null) return
    setProblem(null)
    try {
      const result = await save.mutateAsync(toInput(draft, stored))
      const outcome = outcomeOf(result, shape)
      if (outcome.kind === 'saved') leave(onClose)
      else setProblem(outcome)
    } catch {
      // A thrown store failure is not a refusal: the hub could not read or write, and nothing was saved.
      setProblem({ kind: 'error' })
    }
  }

  const reloadStored = async (): Promise<void> => {
    if (stored === null) return
    const yes = await confirm({
      title: t('v2.gridPresets.editor.reloadTitle'),
      message: t('v2.gridPresets.editor.reloadMessage'),
      confirmLabel: t('v2.gridPresets.editor.reloadConfirm'),
      destructive: true,
    })
    if (!yes) return
    try {
      const fresh = await reload(stored.id)
      if (fresh === null) {
        setProblem(refusalOutcome('not-found', undefined, shape))
        return
      }
      const next = draftOf(fresh)
      setStored(fresh)
      setSaved(next)
      setDraft(next)
      setSelected(null)
      setProblem(null)
    } catch {
      setProblem({ kind: 'error' })
    }
  }

  const changeGrid = async (next: { readonly family: GridPresetFamily; readonly density: GridPresetDensity }): Promise<void> => {
    const result = changeLayout(draft, next)
    if (result.dropped.length > 0) {
      const names = result.dropped.map((cell) => shownName(cell, nameOf(cell.deviceId))).join(', ')
      const yes = await confirm({
        title: t('v2.gridPresets.editor.dropTitle', { count: result.dropped.length }),
        message: t('v2.gridPresets.editor.dropMessage', { names, count: result.dropped.length }),
        confirmLabel: t('v2.gridPresets.editor.dropConfirm'),
        destructive: true,
      })
      if (!yes) return
    }
    setDraft(result.draft)
    setSelected(null)
  }

  const picked = (slot: number, deviceId: number): void => {
    const placed: PlaceResult =
      cellStartingAt(draft.cells, slot) === undefined ? placeDevice(draft, slot, deviceId) : replaceDevice(draft, slot, deviceId)
    if (placed.kind === 'refused') {
      setProblem(refusalOutcome(placed.reason, slot, shape))
      return
    }
    setProblem(null)
    setDraft(placed.draft)
    setSelected(slot)
  }

  const actions: readonly HeaderAction[] = [
    {
      id: 'save',
      icon: Check,
      label: t('v2.gridPresets.editor.save'),
      caption: t('v2.gridPresets.editor.save'),
      appearance: 'badge',
      onPress: () => void submit(),
      disabled: blocker !== null || !dirty || save.isPending,
      testID: 'grid-editor-save',
    },
  ]

  return (
    <>
      <ScreenHeader title={t('v2.gridPresets.editor.title')} onBack={() => leave(onClose)} actions={actions} />
      <KitScreenScroll contentContainerStyle={styles.content} testID="grid-editor">
        <TextField
          label={t('v2.gridPresets.editor.name')}
          value={draft.name}
          onChangeText={(name) => setDraft(setName(draft, name))}
          maxLength={GRID_PRESET_NAME_MAX}
          testID="grid-editor-name"
        />
        <View style={styles.pair}>
          <View style={styles.half}>
            <SegmentedControl
              options={FAMILIES.map((value) => ({ value, label: t(`v2.gridPresets.family.${value}`) }))}
              value={draft.family}
              onChange={(family) => void changeGrid({ family, density: draft.density })}
            />
          </View>
          <View style={styles.half}>
            <SegmentedControl
              options={DENSITIES.map((value) => ({ value, label: t(`v2.gridPresets.density.${value}`) }))}
              value={draft.density}
              onChange={(density) => void changeGrid({ family: draft.family, density })}
            />
          </View>
        </View>
        <GridPreview draft={draft} tiles={tiles} selected={selected} onSelect={(slot) => setSelected(slot)} onAdd={(slot) => setPicking(slot)} />
        {problem !== null ? <ProblemLine problem={problem} onReload={() => void reloadStored()} /> : null}
        {selectedCell !== undefined ? (
          <Section title={t('v2.gridPresets.editor.selected')} testID="grid-selected">
            <Row
              label={t('v2.gridPresets.editor.device')}
              value={nameOf(selectedCell.deviceId)}
              onPress={() => setPicking(selectedCell.slot)}
              testID="grid-selected-device"
            />
            <View style={styles.field}>
              <TextField
                label={t('v2.gridPresets.editor.label')}
                placeholder={nameOf(selectedCell.deviceId)}
                value={selectedCell.label ?? ''}
                onChangeText={(label) => setDraft(setLabel(draft, selectedCell.slot, label))}
                maxLength={GRID_PRESET_LABEL_MAX}
                testID="grid-selected-label"
              />
            </View>
            <View style={styles.field}>
              <Text style={[styles.fieldLabel, { color: colors.foregroundMuted }]}>{t('v2.gridPresets.editor.width')}</Text>
              <SegmentedControl
                options={[
                  { value: '1', label: t('v2.gridPresets.editor.slots', { count: 1 }) },
                  { value: '2', label: t('v2.gridPresets.editor.slots', { count: 2 }) },
                ]}
                value={String(selectedCell.span)}
                onChange={(value) => setDraft(setSpan(draft, selectedCell.slot, value === '2' ? 2 : 1))}
              />
              {selectedCell.span === 1 && !canWiden(draft, selectedCell.slot) ? (
                <Text style={[styles.hint, { color: colors.foregroundMuted }]} testID="grid-width-hint">
                  {t('v2.gridPresets.editor.widthHint')}
                </Text>
              ) : null}
            </View>
            <Row
              label={t('v2.gridPresets.editor.remove')}
              danger
              onPress={() => {
                setDraft(removeCell(draft, selectedCell.slot))
                setSelected(null)
              }}
              last
              testID="grid-selected-remove"
            />
          </Section>
        ) : null}
        {blocker === 'name' && dirty ? (
          <Text style={[styles.hint, { color: colors.foregroundMuted }]} testID="grid-name-hint">
            {t('v2.gridPresets.editor.nameRequired')}
          </Text>
        ) : null}
      </KitScreenScroll>
      {picking !== null ? (
        <DeviceValueSheet
          kind="device"
          multiple={false}
          value={[]}
          title={t('v2.gridPresets.editor.pickTitle')}
          excludeIds={draft.cells.filter((cell) => cell.slot !== picking).map((cell) => cell.deviceId)}
          recentKey="grid-presets"
          onChange={(values) => {
            const first = values[0]
            if (first !== undefined) picked(picking, first.deviceId)
          }}
          onClose={() => setPicking(null)}
          testID="grid-device-sheet"
        />
      ) : null}
    </>
  )
}

function ProblemLine({ problem, onReload }: { readonly problem: Problem; readonly onReload: () => void }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const text =
    problem.kind === 'error'
      ? t('v2.gridPresets.error.save')
      : problem.kind === 'stale'
        ? t('v2.gridPresets.refusal.stale')
        : t(problem.key, problem.params)
  return (
    <View style={styles.problem} testID="grid-problem">
      <Text style={[styles.hint, { color: colors.danger }]}>{text}</Text>
      {problem.kind === 'stale' ? <Button kind="secondary" label={t('v2.gridPresets.editor.reload')} onPress={onReload} testID="grid-reload" /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.xl, paddingBottom: SPACING['3xl'], gap: SPACING.xl },
  pair: { flexDirection: 'row', gap: SPACING.md },
  half: { flex: 1 },
  field: { padding: SPACING.lg, gap: SPACING.md },
  fieldLabel: { fontSize: TYPOGRAPHY.size.sm },
  hint: { fontSize: TYPOGRAPHY.size.sm },
  problem: { gap: SPACING.md },
})
