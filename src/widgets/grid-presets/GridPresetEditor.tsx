/**
 * The Devices grid editor (planning#1431): name, family, density, the preview, and the selected cell's device, label,
 * width and Remove. The edits live in a local draft; Save sends the whole preset with the version it was read at.
 * A change of family or density that leaves cells that no longer fit names them and asks first.
 */
import React, { useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { ScreenHeader, type HeaderAction } from '../../components/ScreenHeader.js'
import { DeviceValueSheet } from '../../components/device-value-picker/DeviceValueSheet.js'
import { Button } from '../../components/ui/Button.js'
import { useConfirm, usePrompt } from '../../components/ui/confirm.js'
import { KitScreenScroll } from '../../components/ui/KitScreenScroll.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { SegmentedControl } from '../../components/ui/SegmentedControl.js'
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
  drawsTitle,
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
  setTitle,
  shownName,
  toInput,
  type PlaceResult,
} from './grid-preset-model.js'
import { GRID_PRESET_LABEL_MAX, GRID_PRESET_NAME_MAX } from '@dominevo/types/client'
import { commandErrorText } from '../../lib/command-error-text.js'
import { outcomeOf, refusalOutcome, type RefusalOutcome } from './grid-preset-refusals.js'
import type { GridPreset, GridPresetDensity, GridPresetDraft, GridPresetFamily } from './grid-preset-types.js'
import { GridPreview } from './GridPreview.js'
import { useConfirmedDeleteGridPreset, useGridTiles, useReloadGridPreset, useSaveGridPreset } from './use-grid-presets.js'

const FAMILIES: readonly GridPresetFamily[] = ['medium', 'large']
/** Wide enough for "1 slot" and "2 slots" side by side; the segmented control has no width of its own. */
const WIDTH_CONTROL = 180
/** Shown in place of a device's name until the hub has answered for it. */
const WAITING_NAME = '…'
const DENSITIES: readonly GridPresetDensity[] = ['compact', 'extended']

type Problem = RefusalOutcome | { readonly kind: 'error'; readonly key?: string; readonly cause?: unknown }

export interface GridPresetEditorProps {
  /** The preset being edited; `null` creates a new one. */
  readonly initial: GridPreset | null
  /** The slot selected on open (the screenshots draw a selected cell). */
  readonly initialSlot?: number
  /** Back to the list, after a save or a cancel. */
  readonly onClose: () => void
}

export function GridPresetEditor({ initial, initialSlot, onClose }: GridPresetEditorProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const confirm = useConfirm()
  const save = useSaveGridPreset()
  const reload = useReloadGridPreset()
  const prompt = usePrompt()
  const deleteWithConfirm = useConfirmedDeleteGridPreset()
  const [stored, setStored] = useState<GridPreset | null>(initial)
  const [saved, setSaved] = useState<GridPresetDraft>(() => (initial === null ? NEW_DRAFT : draftOf(initial)))
  const [draft, setDraft] = useState<GridPresetDraft>(saved)
  const [selected, setSelected] = useState<number | null>(initialSlot ?? null)
  const [picking, setPicking] = useState<number | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const grid = useGridTiles(deviceIdsOf(draft))
  const { tiles } = grid
  // A second tap in the same frame would start a second call before the first has re-rendered the button disabled.
  const busy = useRef(false)

  const dirty = isDirty(draft, saved)
  const blocker = saveBlocker(draft)
  useRegisterUnsavedChanges(dirty)
  const askDiscard = (): Promise<boolean> =>
    confirm({
      title: t('v2.gridPresets.editor.discardTitle'),
      message: t('v2.gridPresets.editor.discardMessage'),
      confirmLabel: t('v2.gridPresets.editor.discardConfirm'),
      destructive: true,
    })
  // The system back and a swipe are held by the guard and asked there; the header's own Cancel asks here.
  const leave = useLeaveGuard(dirty, askDiscard)
  const cancel = async (): Promise<void> => {
    if (!dirty || (await askDiscard())) leave(onClose)
  }

  const selectedCell = selected === null ? undefined : cellStartingAt(draft.cells, selected)
  const nameOf = (deviceId: number): string =>
    tiles.get(deviceId)?.name ?? (grid.state === 'pending' || grid.state === 'failed' ? WAITING_NAME : t('v2.gridPresets.editor.unavailableDevice'))
  const shape = gridShapeOf(draft.family, draft.density)

  const submit = async (): Promise<void> => {
    if (blocker !== null || busy.current) return
    busy.current = true
    setProblem(null)
    try {
      const result = await save.mutateAsync(toInput(draft, stored))
      const outcome = outcomeOf(result, shape)
      if (outcome.kind !== 'saved') setProblem(outcome)
      else if (result.status === 'ok' && draft.title.trim() !== '' && draftOf(result.preset).title === '') {
        // A hub that does not know the title saves the rest and says nothing: show what it kept.
        setStored(result.preset)
        setSaved(draftOf(result.preset))
        setDraft(draftOf(result.preset))
        setProblem({ kind: 'error', key: 'v2.gridPresets.error.titleNotKept' })
      } else leave(onClose)
    } catch (cause) {
      // A thrown store failure is not a refusal: nothing was saved, unless the answer itself was lost.
      setProblem({ kind: 'error', cause })
    } finally {
      busy.current = false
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
    // The confirm names the devices it would drop: wait for the hub to say which they are.
    if (grid.state === 'pending' || grid.state === 'failed') {
      setProblem({ kind: 'error', key: 'v2.gridPresets.error.tilesNotReady' })
      return
    }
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

  const editName = async (): Promise<void> => {
    const answer = await prompt({
      title: t('v2.gridPresets.editor.name'),
      initialValue: draft.name,
      submitLabel: t('v2.gridPresets.editor.done'),
    })
    if (answer !== null) setDraft(setName(draft, answer))
  }

  const editTitle = async (): Promise<void> => {
    const answer = await prompt({
      title: t('v2.gridPresets.editor.gridTitle'),
      message: t('v2.gridPresets.editor.gridTitlePrompt'),
      initialValue: draft.title,
      submitLabel: t('v2.gridPresets.editor.done'),
    })
    if (answer !== null) setDraft(setTitle(draft, answer))
  }

  const editLabel = async (slot: number, deviceName: string, current: string | undefined): Promise<void> => {
    const answer = await prompt({
      title: t('v2.gridPresets.editor.label'),
      message: t('v2.gridPresets.editor.labelPrompt', { name: deviceName }),
      placeholder: deviceName,
      initialValue: current ?? '',
      submitLabel: t('v2.gridPresets.editor.done'),
    })
    if (answer !== null) setDraft(setLabel(draft, slot, answer))
  }

  const deleteGrid = async (): Promise<void> => {
    if (stored === null || busy.current) return
    busy.current = true
    try {
      const outcome = await deleteWithConfirm({ id: stored.id, name: stored.name })
      if (outcome === 'deleted') leave(onClose)
      else if (outcome === 'not-found') setProblem(refusalOutcome('not-found', undefined, shape))
    } catch (cause) {
      setProblem({ kind: 'error', key: 'v2.gridPresets.error.delete', cause })
    } finally {
      busy.current = false
    }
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
      <ScreenHeader title={t('v2.gridPresets.editor.title')} onBack={() => void cancel()} actions={actions} />
      <KitScreenScroll contentContainerStyle={styles.content} testID="grid-editor">
        <Section testID="grid-name-card">
          <Row
            label={t('v2.gridPresets.editor.name')}
            value={draft.name === '' ? t('v2.gridPresets.editor.namePlaceholder') : draft.name}
            onPress={() => void editName()}
            testID="grid-editor-name"
          />
          <Row
            label={t('v2.gridPresets.editor.gridTitle')}
            value={draft.title === '' ? t('v2.gridPresets.editor.gridTitleNone') : draft.title}
            footnote={draft.title !== '' && !drawsTitle(draft) ? t('v2.gridPresets.editor.gridTitleLargeOnly') : undefined}
            onPress={() => void editTitle()}
            last
            testID="grid-editor-title"
          />
        </Section>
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
        {grid.state === 'failed' ? (
          <View style={styles.problem} testID="grid-tiles-error">
            <Text style={[styles.hint, { color: colors.danger }]}>{t('v2.gridPresets.editor.tilesError')}</Text>
            <Button kind="secondary" label={t('v2.gridPresets.editor.tilesRetry')} onPress={grid.retry} testID="grid-tiles-retry" />
          </View>
        ) : null}
        <GridPreview draft={draft} tiles={tiles} tilesState={grid.state} selected={selected} onSelect={(slot) => setSelected(slot)} onAdd={(slot) => setPicking(slot)} />
        {problem !== null ? <ProblemLine problem={problem} onReload={() => void reloadStored()} /> : null}
        {selectedCell !== undefined ? (
          <Section title={t('v2.gridPresets.editor.selected')} testID="grid-selected">
            <Row
              label={t('v2.gridPresets.editor.device')}
              value={nameOf(selectedCell.deviceId)}
              onPress={() => setPicking(selectedCell.slot)}
              testID="grid-selected-device"
            />
            <Row
              label={t('v2.gridPresets.editor.label')}
              value={selectedCell.label ?? nameOf(selectedCell.deviceId)}
              onPress={() => void editLabel(selectedCell.slot, nameOf(selectedCell.deviceId), selectedCell.label)}
              testID="grid-selected-label"
            />
            <Row
              label={t('v2.gridPresets.editor.width')}
              right={
                <View style={styles.widthControl}>
                  <SegmentedControl
                    options={[
                      { value: '1', label: t('v2.gridPresets.editor.slots', { count: 1 }) },
                      { value: '2', label: t('v2.gridPresets.editor.slots', { count: 2 }) },
                    ]}
                    value={String(selectedCell.span)}
                    onChange={(value) => setDraft(setSpan(draft, selectedCell.slot, value === '2' ? 2 : 1))}
                  />
                </View>
              }
              footnote={selectedCell.span === 1 && !canWiden(draft, selectedCell.slot) ? t('v2.gridPresets.editor.widthHint') : undefined}
              testID="grid-selected-width"
            />
            <Row
              label={t('v2.gridPresets.editor.remove')}
              danger
              action
              onPress={() => {
                setDraft(removeCell(draft, selectedCell.slot))
                setSelected(null)
              }}
              last
              testID="grid-selected-remove"
            />
          </Section>
        ) : null}
        {stored !== null ? (
          <Section testID="grid-delete-card">
            <Row label={t('v2.gridPresets.delete.row')} danger action onPress={() => void deleteGrid()} last testID="grid-delete" />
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
      ? commandErrorText(t, problem.cause, t(problem.key ?? 'v2.gridPresets.error.save'))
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
  widthControl: { width: WIDTH_CONTROL },
  rowHint: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.md },
  hint: { fontSize: TYPOGRAPHY.size.sm },
  problem: { gap: SPACING.md },
})
