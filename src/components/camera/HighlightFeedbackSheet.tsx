/**
 * HighlightFeedbackSheet — the ONE place the vibration and sound of the highlight
 * triggers are tuned (planning#861): how strong the buzz is, which tone plays and
 * how loud. Shared by all three triggers; which trigger uses them is decided by
 * each trigger's "React with" chips.
 */
import React from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { X } from '../../lib/icons.js'
import { SheetModal } from '../ui/SheetModal.js'
import { SegmentedControl, type SegmentOption } from '../ui/SegmentedControl.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import type { GridHighlightSettings } from '../../store/grid-store.js'
import type {
  HighlightSoundTone,
  HighlightSoundVolume,
  HighlightVibrationIntensity,
} from '../../../shared/highlight-actions.js'

export interface HighlightFeedbackSheetProps {
  readonly visible: boolean
  readonly onClose: () => void
  readonly highlight: GridHighlightSettings
  readonly onSetHighlight: (patch: Partial<GridHighlightSettings>) => void
}

export function HighlightFeedbackSheet({
  visible,
  onClose,
  highlight,
  onSetHighlight,
}: HighlightFeedbackSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const { colors } = useTheme()
  const intensity: readonly SegmentOption<HighlightVibrationIntensity>[] = [
    { value: 'light', label: t('v2.gridBuilder.highlightIntensityLight') },
    { value: 'medium', label: t('v2.gridBuilder.highlightIntensityMedium') },
    { value: 'heavy', label: t('v2.gridBuilder.highlightIntensityHeavy') },
  ]
  const tone: readonly SegmentOption<HighlightSoundTone>[] = [
    { value: 'beep', label: t('v2.gridBuilder.highlightToneBeep') },
    { value: 'chime', label: t('v2.gridBuilder.highlightToneChime') },
    { value: 'alert', label: t('v2.gridBuilder.highlightToneAlert') },
  ]
  const volume: readonly SegmentOption<HighlightSoundVolume>[] = [
    { value: 'low', label: t('v2.gridBuilder.highlightAudioLow') },
    { value: 'mid', label: t('v2.gridBuilder.highlightAudioMid') },
    { value: 'high', label: t('v2.gridBuilder.highlightAudioHigh') },
  ]
  const caption = (key: string): React.JSX.Element => (
    <Text style={[styles.caption, { color: colors.foregroundMuted }]}>{t(key)}</Text>
  )
  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.foreground }]}>
          {t('v2.gridBuilder.highlightFeedbackRow')}
        </Text>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t('v2.gridBuilder.highlightFeedbackClose')}
          style={[styles.iconBtn, { backgroundColor: colors.surface }]}
        >
          <X size={18} color={colors.foreground} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.scroll}>
        {caption('v2.gridBuilder.highlightVibrationIntensity')}
        <SegmentedControl
          options={intensity}
          value={highlight.vibrationIntensity}
          onChange={(v) => onSetHighlight({ vibrationIntensity: v })}
        />
        {caption('v2.gridBuilder.highlightSoundTone')}
        <SegmentedControl
          options={tone}
          value={highlight.soundTone}
          onChange={(v) => onSetHighlight({ soundTone: v })}
        />
        {caption('v2.gridBuilder.highlightSoundVolume')}
        <SegmentedControl
          options={volume}
          value={highlight.soundVolume}
          onChange={(v) => onSetHighlight({ soundVolume: v })}
        />
        <Text style={[styles.hint, { color: colors.foregroundSubtle }]}>
          {t('v2.gridBuilder.highlightFeedbackHint')}
        </Text>
      </ScrollView>
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  sheet: { padding: SPACING.xl, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.bold },
  iconBtn: { width: 32, height: 32, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  scroll: { paddingTop: SPACING.lg, gap: SPACING.sm },
  caption: { fontSize: TYPOGRAPHY.size.sm, marginTop: SPACING.md },
  hint: { fontSize: TYPOGRAPHY.size.sm, marginTop: SPACING.lg },
})
