/**
 * OptionRow — one answer option: idle, chosen, right or wrong.
 *
 * Right and wrong are drawn with a shape (check, cross) AND a word, and the word is part of the accessible name
 * ("Paris, Right"); colour only reinforces. The row has the touch height of its sibling rows (`CONTROL.lg`) and grows
 * with the system text size; a long option wraps, a long single word breaks inside the row, and the state word moves
 * under the option when the two do not fit side by side (large text).
 */
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Check, CircleDot, X } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { CONTROL, RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { optionIndicator, optionWordKey, type OptionState } from './option-row-model.js'

export type { OptionState } from './option-row-model.js'

export interface OptionRowProps {
  readonly label: string
  readonly state: OptionState
  readonly onPress: () => void
  /** Not available (an answered question): dimmed, never pressable, announced as disabled. */
  readonly disabled?: boolean
  readonly testID?: string
}

const INDICATOR_SIZE = 20
/** The share of the row the option keeps before the state word gives way to a second line. */
const LABEL_MIN_WIDTH = '60%'

export function OptionRow({ label, state, onPress, disabled = false, testID }: OptionRowProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const wordKey = optionWordKey(state)
  const word = wordKey === 'v2.kit.option.right' ? t('v2.kit.option.right') : wordKey === 'v2.kit.option.wrong' ? t('v2.kit.option.wrong') : null
  const tone = state === 'right' ? colors.success : state === 'wrong' ? colors.danger : state === 'chosen' ? colors.primary : colors.border
  const ink = disabled && state === 'idle' ? colors.foregroundDisabled : colors.foreground
  const shape = optionIndicator(state)
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={word === null ? label : `${label}, ${word}`}
      accessibilityState={{ checked: state === 'chosen', disabled }}
      aria-checked={state === 'chosen'}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      style={[styles.row, { backgroundColor: colors.surface, borderColor: tone, borderWidth: state === 'idle' ? 1 : 2 }]}
    >
      <View style={styles.indicator}>
        {shape === 'ring' ? <View style={[styles.ring, { borderColor: colors.foregroundSubtle }]} /> : null}
        {shape === 'dot' ? <CircleDot size={INDICATOR_SIZE} color={tone} /> : null}
        {shape === 'check' ? <Check size={INDICATOR_SIZE} color={tone} /> : null}
        {shape === 'cross' ? <X size={INDICATOR_SIZE} color={tone} /> : null}
      </View>
      <View style={styles.content}>
        <Text style={[styles.label, { color: ink }]}>{label}</Text>
        {word !== null ? <Text style={[styles.word, { color: tone }]}>{word}</Text> : null}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.lg,
    minHeight: CONTROL.lg,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.lg,
    borderRadius: RADIUS.lg,
  },
  indicator: { width: INDICATOR_SIZE, height: INDICATOR_SIZE, alignItems: 'center', justifyContent: 'center' },
  ring: { width: INDICATOR_SIZE - 2, height: INDICATOR_SIZE - 2, borderRadius: RADIUS.pill, borderWidth: 2 },
  content: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: SPACING.lg },
  // The minimum is what sends the state word to its own line; being explicit, it also lets a long word break.
  label: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: LABEL_MIN_WIDTH, fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.regular },
  word: { maxWidth: '100%', fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
})
