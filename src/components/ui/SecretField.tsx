/**
 * SecretField — a secret input that NEVER shows what is stored: the hub tells the app only
 * whether a value is set, so the field says "Set" / "Not set" and takes a replacement. Explicit
 * Clear (undoable until saved). What it reports is a `SecretChange`, not a value
 * (`secret-field-model.ts`).
 */
import React, { useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { canClearSecret, KEEP_SECRET, secretInputText, secretStatus, typedSecret, type SecretChange } from './secret-field-model.js'

export interface SecretFieldProps {
  readonly label: string
  /** Whether the hub holds a value. The value itself is never given to the app. */
  readonly isSet: boolean
  readonly change: SecretChange
  readonly onChange: (change: SecretChange) => void
  readonly error?: string
  readonly disabled?: boolean
  readonly testID?: string
}

export function SecretField({ label, isSet, change, onChange, error, disabled = false, testID }: SecretFieldProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const [reveal, setReveal] = useState(false)
  const status = secretStatus(isSet, change)
  const statusText = t(`v2.kit.secret.${status}`)
  const clearing = change.kind === 'clear'
  const statusColor = status === 'set' ? colors.success : status === 'will-clear' ? colors.danger : colors.foregroundMuted
  return (
    <View style={styles.field}>
      <View style={styles.head}>
        <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
        <Text testID={testID !== undefined ? `${testID}-status` : undefined} style={[styles.status, { color: statusColor }]}>{statusText}</Text>
      </View>
      {clearing ? null : (
        <View style={[styles.inputRow, { backgroundColor: colors.surface, borderColor: error !== undefined ? colors.danger : colors.border }]}>
          <TextInput
            testID={testID}
            value={secretInputText(change)}
            onChangeText={(text) => onChange(typedSecret(text))}
            secureTextEntry={!reveal}
            editable={!disabled}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            textContentType="none"
            placeholder={isSet ? '••••••••' : t('v2.kit.secret.placeholder', { defaultValue: 'Enter a value' })}
            placeholderTextColor={colors.foregroundSubtle}
            accessibilityLabel={label}
            style={[styles.input, { color: colors.foreground }]}
          />
          {change.kind === 'set' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={reveal ? t('v2.kit.secret.hide', { defaultValue: 'Hide' }) : t('v2.kit.secret.show', { defaultValue: 'Show' })}
              hitSlop={SPACING.lg}
              onPress={() => setReveal((r) => !r)}
            >
              {reveal ? <EyeOff size={16} color={colors.foregroundMuted} /> : <Eye size={16} color={colors.foregroundMuted} />}
            </Pressable>
          ) : null}
        </View>
      )}
      <View style={styles.actions}>
        {canClearSecret(isSet, change) ? (
          <Pressable accessibilityRole="button" disabled={disabled} onPress={() => onChange({ kind: 'clear' })}>
            <Text style={[styles.action, { color: colors.danger }]}>{t('v2.kit.secret.clear', { defaultValue: 'Clear' })}</Text>
          </Pressable>
        ) : null}
        {clearing ? (
          <Pressable accessibilityRole="button" onPress={() => onChange(KEEP_SECRET)}>
            <Text style={[styles.action, { color: colors.primary }]}>{t('v2.kit.secret.undo', { defaultValue: 'Undo' })}</Text>
          </Pressable>
        ) : null}
      </View>
      {error !== undefined ? <Text accessibilityRole="alert" style={[styles.error, { color: colors.danger }]}>{error}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  field: { gap: SPACING.md },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: SPACING.lg },
  label: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  status: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingHorizontal: SPACING.lg, borderRadius: RADIUS.lg, borderWidth: 1 },
  input: { flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.size.md, paddingVertical: SPACING.lg },
  actions: { flexDirection: 'row', gap: SPACING.xl },
  action: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.bold },
  error: { fontSize: TYPOGRAPHY.size.sm },
})
