/** SearchField — a controlled search box with a clear button. The query is the caller's; filtering is `matchesQuery`. */
import React from 'react'
import { Pressable, StyleSheet, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Search, X } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'

export interface SearchFieldProps {
  readonly value: string
  readonly onChange: (value: string) => void
  readonly placeholder?: string
  readonly autoFocus?: boolean
  /** Enter, or the keyboard's search key. The field keeps the focus. */
  readonly onSubmit?: () => void
  readonly testID?: string
}

export function SearchField({ value, onChange, placeholder, autoFocus, onSubmit, testID }: SearchFieldProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const hint = placeholder ?? t('v2.kit.search.placeholder', { defaultValue: 'Search' })
  return (
    <View style={[styles.field, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Search size={14} color={colors.foregroundMuted} />
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChange}
        autoCorrect={false}
        autoCapitalize="none"
        autoFocus={autoFocus}
        placeholder={hint}
        placeholderTextColor={colors.foregroundSubtle}
        accessibilityLabel={hint}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
        submitBehavior={onSubmit === undefined ? undefined : 'submit'}
        style={[styles.input, { color: colors.foreground }]}
      />
      {value !== '' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('v2.kit.search.clear', { defaultValue: 'Clear search' })}
          hitSlop={SPACING.lg}
          onPress={() => onChange('')}
        >
          <X size={14} color={colors.foregroundMuted} />
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  field: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md, borderRadius: RADIUS.lg, borderWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.size.md, paddingVertical: SPACING.sm },
})
