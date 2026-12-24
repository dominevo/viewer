/**
 * SpanEditBar — the bar a wall wears while it is sized in place (planning#1258).
 *
 * It replaces the control bar for the length of the edit, names the orientation
 * being edited (the sizes are kept per orientation), and carries Reset, Cancel
 * and Done. The tiles themselves carry the handles (the embed's span editor).
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useTheme } from '../../theme/theme-provider.js'
import { accentInk, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import type { Orientation } from '../../grid/wall-spans.js'
import { GlassButton } from '../ui/GlassButton.js'
import { GlassSurface } from '../ui/GlassSurface.js'

export interface SpanEditBarProps {
  readonly orientation: Orientation
  /** Done has something to store (the draft differs from what the wall had). */
  readonly dirty: boolean
  /** Some tile is not 1×1, so Reset has something to clear. */
  readonly canReset: boolean
  readonly onReset: () => void
  readonly onCancel: () => void
  readonly onDone: () => void
  /** Distance from the top edge (the safe area). */
  readonly top: number
}

export function SpanEditBar({ orientation, canReset, onReset, onCancel, onDone, top }: SpanEditBarProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors, mode } = useTheme()
  const where = t(orientation === 'portrait' ? 'v2.wallEdit.portrait' : 'v2.wallEdit.landscape')
  return (
    <View pointerEvents="box-none" style={[styles.layer, { top: top + SPACING.sm }]}>
      {/* ui-check-ok: a wrapping title and hint beside text pills; GlassActionBar would change the layout (pre-existing) */}
      <GlassSurface variant="bar" contentStyle={styles.bar} testID="span-edit-bar">
        <View style={styles.words}>
          <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>
            {t('v2.wallEdit.editing', { orientation: where })}
          </Text>
          <Text style={[styles.hint, { color: colors.foregroundMuted }]} numberOfLines={1}>
            {t('v2.wallEdit.hint')}
          </Text>
        </View>
        <View style={styles.buttons}>
          <GlassButton shape="pill" label={t('v2.wallEdit.reset')} onPress={onReset} disabled={!canReset} contentStyle={styles.pill}>
            <Text style={[styles.pillText, { color: colors.foreground }]}>{t('v2.wallEdit.reset')}</Text>
          </GlassButton>
          <GlassButton shape="pill" label={t('v2.wallEdit.cancel')} onPress={onCancel} contentStyle={styles.pill}>
            <Text style={[styles.pillText, { color: colors.foreground }]}>{t('v2.wallEdit.cancel')}</Text>
          </GlassButton>
          <GlassButton shape="pill" label={t('v2.wallEdit.done')} onPress={onDone} active contentStyle={styles.pill}>
            <Text style={[styles.pillText, { color: accentInk(mode) }]}>{t('v2.wallEdit.done')}</Text>
          </GlassButton>
        </View>
      </GlassSurface>
    </View>
  )
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: SPACING.md, right: SPACING.md, alignItems: 'center' },
  bar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.lg,
  },
  words: { flexShrink: 1, alignItems: 'center' },
  title: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
  hint: { fontSize: TYPOGRAPHY.size.sm },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  pill: { minHeight: 36, paddingHorizontal: SPACING.md, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
})
