/**
 * compact-more-menu — what the compact bar's trailing "More" (⋯) menu offers
 * (planning#1260). Everything here is an existing control of the full chrome,
 * reached through the SAME binding: the record/export selection
 * (`resolveRecordControl`), the playback-rate ladder of the camera
 * (`clipRateChoices`) and the live lock. Nothing is re-implemented — this only
 * arranges them as rows. Pure, so the rows are asserted, not read off JSX.
 */
import type { RecordControlBinding } from '../../../recording/record-control.js'
import {
  clipControlDisabled,
  clipRateAllowed,
  clipRateChoices,
  clipRateMenuShown,
  type ClipControlsView,
} from '../../../clips/clip-controls.js'
import { formatRateLabel } from '../recorded-transport.js'

export type CompactMoreRow =
  | {
      readonly kind: 'action'
      readonly id: string
      readonly label: string
      readonly selected?: boolean
      readonly disabled?: boolean
      /** A value (speed, live lock): applied at once. Any other row opens or changes something, after the menu is gone. */
      readonly answer?: boolean
      readonly onPress: () => void
    }
  | { readonly kind: 'heading'; readonly id: string; readonly label: string }

export interface CompactMoreLabels {
  readonly selectRange: string
  readonly accept: string
  readonly discard: string
  readonly speed: string
  readonly liveLock: string
}

export interface CompactMoreInput {
  readonly record: RecordControlBinding | undefined
  readonly clipControls: ClipControlsView
  /** Recorded playback only: a live picture has no speed. */
  readonly rateOffered: boolean
  readonly rate: number
  readonly onSelectRate: (rate: number) => void
  readonly liveLocked: boolean
  readonly onToggleLiveLock: () => void
  readonly labels: CompactMoreLabels
}

export function compactMoreRows(input: CompactMoreInput): readonly CompactMoreRow[] {
  const { record, clipControls, labels } = input
  const rows: CompactMoreRow[] = []

  if (record !== undefined) {
    if (record.active) {
      rows.push({
        kind: 'action',
        id: 'accept',
        label: labels.accept,
        disabled: !record.canAccept || record.busy,
        onPress: record.onAccept,
      })
      rows.push({
        kind: 'action',
        id: 'discard',
        label: labels.discard,
        onPress: record.onDiscard,
      })
    } else if (record.menu.includes('selectExport')) {
      rows.push({
        kind: 'action',
        id: 'selectRange',
        label: labels.selectRange,
        onPress: () => record.onMenuAction('selectExport'),
      })
    }
  }

  if (input.rateOffered && clipRateMenuShown(clipControls)) {
    rows.push({ kind: 'heading', id: 'speed', label: labels.speed })
    for (const option of clipRateChoices(clipControls)) {
      rows.push({
        kind: 'action',
        id: `rate-${option}`,
        label: formatRateLabel(option),
        selected: option === input.rate,
        answer: true,
        disabled: clipControlDisabled(clipControls, clipRateAllowed(clipControls.controls, option)),
        onPress: () => input.onSelectRate(option),
      })
    }
  }

  rows.push({
    kind: 'action',
    id: 'liveLock',
    label: labels.liveLock,
    selected: input.liveLocked,
    answer: true,
    onPress: input.onToggleLiveLock,
  })
  return rows
}

/** What Accept says for each kind of running thing — the transport band's own wording. */
export function compactAcceptLabel(
  record: Pick<RecordControlBinding, 'kind' | 'warn' | 'spanLabel'>,
  t: (key: string, options?: { readonly span: string }) => string,
): string {
  if (record.kind === 'capture') return t('v2.theater.keepClip')
  if (record.kind === 'delete') return t('v2.deleteSelection.confirmA11y', { span: record.spanLabel })
  return t(record.warn ? 'v2.exportSelection.savePartialA11y' : 'v2.exportSelection.saveA11y', {
    span: record.spanLabel,
  })
}

/**
 * The More rows, with Clips folded in first when the bar is too narrow to draw
 * its own button: the row calls the SAME clips-mode toggle the button does.
 */
export function withFoldedClips(
  rows: readonly CompactMoreRow[],
  fold: boolean,
  clips: { readonly label: string; readonly active: boolean; readonly onOpen: () => void },
): readonly CompactMoreRow[] {
  if (!fold) return rows
  return [{ kind: 'action', id: 'clips', label: clips.label, selected: clips.active, onPress: clips.onOpen }, ...rows]
}
