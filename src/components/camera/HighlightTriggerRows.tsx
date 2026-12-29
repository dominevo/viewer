/**
 * HighlightTriggerRows — the highlight-trigger editor rows shared by every
 * surface that edits a `GridHighlightSettings` object: the camera-detail
 * overlay panel (the border section), the grid menu and the grid share dialog.
 *
 * Purely presentational: motion toggle, audio toggle + level (meter rungs
 * 2 / 4 / 6, 5s hold), detection toggle + class chips + hold. State +
 * persistence are owned by the caller and driven through `onSetHighlight`
 * patches. The section title (if any) is the caller's — this renders ONLY the
 * rows.
 *
 * ## Every trigger is a switch, and its detail sits behind it
 *
 * Audio used to be the exception: a four-way Off/Low/Mid/High picker between two
 * toggles, which is why it read as a different KIND of control from its
 * neighbours. It is now a switch with the level picker underneath, revealed when
 * on — exactly the shape `detection` already had with its class chips and hold.
 * The stored vocabulary is unchanged (`'off' | 'sensor' | 'level'` + `audioDb`),
 * so nothing needed migrating: `audioLevelFromStored` reads the rung back out of
 * `audioDb` whether the trigger is on or off (see `audio-level`), and the switch
 * re-pins it on the way past, so an off → on round trip lands where it started.
 *
 * The cluster-label select is deliberately NOT one of these rows: it styles the
 * timeline's cluster cards, not the border, so it renders where the timeline is
 * configured (`ClusterLabelRow` below) — bundling it here once put a card
 * setting inside the camera view's border editor.
 */
import React, { useState } from 'react'
import { Pressable, StyleSheet, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Zap, Volume2, Box, Tag, Vibrate, ChevronRight } from '../../lib/icons.js'
import { ActivationRow, PanelToggleRow } from './ActivationRow.js'
import { HighlightActionChips } from './HighlightActionChips.js'
import { HighlightFeedbackSheet } from './HighlightFeedbackSheet.js'
import { SelectRow, type SelectOption } from '../ui/SelectRow.js'
import { SegmentedControl, type SegmentOption } from '../ui/SegmentedControl.js'
import { useTheme } from '../../theme/theme-provider.js'
import { CONTROL, ICON, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { HighlightClassChips } from '../grid/HighlightClassChips.js'
import {
  AUDIO_HIGHLIGHT_HOLD_SEC,
  AUDIO_HIGHLIGHT_LEVEL_ORDER,
  audioLevelFromStored,
  dbfsForAudioUi,
  type AudioHighlightLevel,
} from '../../lib/audio-level.js'
import { classesFromEditor } from '../../../shared/highlight-classes.js'
import { normalizeActions } from '../../../shared/highlight-actions.js'
import type { GridHighlightSettings, GridClusterLabelMode } from '../../store/grid-store.js'

export interface HighlightTriggerRowsProps {
  readonly highlight: GridHighlightSettings
  readonly onSetHighlight: (patch: Partial<GridHighlightSettings>) => void
  /** The detection hold row. Off by default: the hold is a GLOBAL setting
   *  (Settings → Viewing); only the reel, which has its own document, shows it. */
  readonly ownHold?: boolean
}

export function HighlightTriggerRows({ highlight, onSetHighlight, ownHold = false }: HighlightTriggerRowsProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const whenCaption = (
    <Text style={[styles.caption, { color: colors.foregroundMuted }]}>{t('v2.gridBuilder.highlightWhen')}</Text>
  )

  // The audio trigger is a SWITCH with its level behind it — the same shape as
  // `detection` below, and for the same reason: "does this light the border?"
  // and "how loud does it have to be?" are two questions, and folding them into
  // one four-way picker made audio the only trigger on the panel that was not a
  // toggle. The stored mode stays `'off' | 'sensor' | 'level'`; the rung lives in
  // `audioDb` and is read back regardless of the mode, so it survives an off/on.
  const audioOn = highlight.audio !== 'off'
  const audioLevel = audioLevelFromStored(highlight.audio, highlight.audioDb)
  const levelLabel: Readonly<Record<AudioHighlightLevel, string>> = {
    low: t('v2.gridBuilder.highlightAudioLow'),
    mid: t('v2.gridBuilder.highlightAudioMid'),
    high: t('v2.gridBuilder.highlightAudioHigh'),
  }
  const audioLevelOptions: readonly SegmentOption<AudioHighlightLevel>[] =
    AUDIO_HIGHLIGHT_LEVEL_ORDER.map((ui) => ({ value: ui, label: levelLabel[ui] }))
  // Every audio edit — the switch in EITHER direction, and the level picker —
  // writes the same three fields. Off pins the rung it was showing rather than
  // writing the mode alone: a legacy `'sensor'` carries a dB number that never
  // meant anything, and leaving it standing would bring the trigger back one
  // rung away from where the operator last saw it.
  const setAudio = (on: boolean, ui: AudioHighlightLevel): void =>
    onSetHighlight({
      audio: on ? 'level' : 'off',
      audioDb: dbfsForAudioUi(ui),
      audioHoldSec: AUDIO_HIGHLIGHT_HOLD_SEC,
    })
  const holdOptions: readonly SelectOption<number>[] = [2, 3, 5, 8].map((v) => ({ value: v, label: `${v}s` }))

  return (
    <>
      <ActivationRow
        icon={Zap}
        label={t('v2.gridBuilder.highlightMotion')}
        on={highlight.motion}
        onToggle={() => onSetHighlight({ motion: !highlight.motion })}
      >
        <HighlightActionChips
          actions={normalizeActions(highlight.motionActions)}
          onChange={(next) => onSetHighlight({ motionActions: next })}
        />
      </ActivationRow>
      <ActivationRow
        icon={Volume2}
        label={t('v2.gridBuilder.highlightAudio')}
        on={audioOn}
        onToggle={() => setAudio(!audioOn, audioLevel)}
      >
        {whenCaption}
        <SegmentedControl
          options={audioLevelOptions}
          value={audioLevel}
          onChange={(ui) => setAudio(true, ui)}
        />
        <HighlightActionChips
          actions={normalizeActions(highlight.audioActions)}
          onChange={(next) => onSetHighlight({ audioActions: next })}
        />
      </ActivationRow>
      <ActivationRow
        icon={Box}
        label={t('v2.gridBuilder.highlightDetection')}
        on={highlight.detection}
        onToggle={() => onSetHighlight({ detection: !highlight.detection })}
      >
        {whenCaption}
        <HighlightClassChips
          selected={highlight.detectionClasses}
          onChange={(next) =>
            // Nothing ticked turns detection off; every class ticked is stored as "any".
            onSetHighlight(
              next.length === 0
                ? { detection: false, detectionClasses: [] }
                : { detectionClasses: classesFromEditor(next) },
            )
          }
        />
        {ownHold ? (
          <SelectRow
            icon={Box}
            label={t('v2.gridBuilder.highlightHold')}
            options={holdOptions}
            value={highlight.detectionHoldSec}
            onChange={(v) => onSetHighlight({ detectionHoldSec: v })}
          />
        ) : null}
        <HighlightActionChips
          actions={normalizeActions(highlight.detectionActions)}
          onChange={(next) => onSetHighlight({ detectionActions: next })}
        />
      </ActivationRow>
      <Pressable
        onPress={() => setFeedbackOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={t('v2.gridBuilder.highlightFeedbackRow')}
        style={styles.feedbackRow}
      >
        <Vibrate size={ICON.md} color={colors.foregroundMuted} />
        <Text style={[styles.feedbackLabel, { color: colors.foreground }]}>
          {t('v2.gridBuilder.highlightFeedbackRow')}
        </Text>
        <ChevronRight size={ICON.md} color={colors.foregroundMuted} />
      </Pressable>
      <HighlightFeedbackSheet
        visible={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        highlight={highlight}
        onSetHighlight={onSetHighlight}
      />
    </>
  )
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPOGRAPHY.size.sm, marginTop: SPACING.md, marginBottom: SPACING.sm },
  feedbackRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: CONTROL.lg },
  feedbackLabel: { flex: 1, fontSize: TYPOGRAPHY.size.md },
})

export interface ClusterLabelRowProps {
  readonly value: GridClusterLabelMode
  readonly onChange: (mode: GridClusterLabelMode) => void
}

/** The cluster-card label mode (icon vs text). A TIMELINE-presentation setting
 *  that shares the `GridHighlightSettings` document with the border triggers —
 *  rendered by the surfaces that configure the timeline/grid cards, never by
 *  the overlay's border section. */
export function ClusterLabelRow({ value, onChange }: ClusterLabelRowProps) {
  const { t } = useTranslation()
  const clusterLabelOptions: readonly SelectOption<GridClusterLabelMode>[] = [
    { value: 'icon', label: t('v2.gridBuilder.clusterLabelIcon') },
    { value: 'text', label: t('v2.gridBuilder.clusterLabelText') },
  ]
  return (
    <SelectRow
      icon={Tag}
      label={t('v2.gridBuilder.clusterLabel')}
      options={clusterLabelOptions}
      value={value}
      onChange={onChange}
    />
  )
}

// The switch row moved to `ActivationRow` (it is the row's own head); kept
// importable from here for the surfaces that already take it from this module.
export { PanelToggleRow }
