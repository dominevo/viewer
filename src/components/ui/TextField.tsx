import React from 'react'
import { StyleSheet, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native'

import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'

export interface TextFieldProps {
  readonly value: string
  readonly onChangeText: (next: string) => void
  /** What the field is, for the screen reader (and the empty field's hint when it has no `placeholder`). */
  readonly label: string
  readonly placeholder?: string
  /** One sentence saying what is wrong: the field turns danger and the sentence sits under it. */
  readonly error?: string
  /** Text after the value, inside the field (a unit). */
  readonly suffix?: string
  readonly keyboardType?: KeyboardTypeOptions
  /** `none` for an address, a name the hub reads as typed. Default: the platform's. */
  readonly autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters'
  readonly maxLength?: number
  readonly disabled?: boolean
  readonly testID?: string
}

/**
 * TextField — a single-line text input for a form: the page background inside a card, a hairline border that turns
 * danger with its message under it. Use it for a name, a caption or a number typed in a unit; a search box is
 * `SearchField`, a secret is `SecretField`. It is as tall as its content; to share a row, wrap it in a flexed view.
 */
export function TextField({
  value,
  onChangeText,
  label,
  placeholder,
  error,
  suffix,
  keyboardType,
  autoCapitalize,
  maxLength,
  disabled = false,
  testID,
}: TextFieldProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.root}>
      <View
        style={[
          styles.field,
          { backgroundColor: colors.background, borderColor: error === undefined ? colors.border : colors.danger },
        ]}
      >
        <TextInput
          testID={testID}
          value={value}
          onChangeText={onChangeText}
          editable={!disabled}
          placeholder={placeholder ?? label}
          placeholderTextColor={colors.foregroundSubtle}
          accessibilityLabel={label}
          keyboardType={keyboardType}
          maxLength={maxLength}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          style={[styles.input, { color: disabled ? colors.foregroundDisabled : colors.foreground }]}
        />
        {suffix !== undefined ? <Text style={[styles.suffix, { color: colors.foregroundMuted }]}>{suffix}</Text> : null}
      </View>
      {error !== undefined ? (
        <Text accessibilityRole="alert" style={[styles.error, { color: colors.danger }]}>
          {error}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  // No `flex: 1`: in a card with no height of its own (a sheet) a zero basis leaves the field no height on a phone.
  root: { gap: SPACING.sm },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: 40,
  },
  input: { flex: 1, fontSize: TYPOGRAPHY.size.md, paddingVertical: SPACING.md },
  suffix: { fontSize: TYPOGRAPHY.size.md },
  error: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
})
