/**
 * SecretField — a secret input that NEVER shows what is stored: the hub tells the app only
 * whether a value is set, so the field says "Set" / "Not set" and takes a replacement. Explicit
 * Clear (undoable until saved). `SecretInput` is the box alone, for the settings form whose eye may ask the hub for the stored
 * value (`kit-settings-secret-cell`). What `SecretField` reports is a `SecretChange`, not a value
 * (`secret-field-model.ts`).
 */
import React, { useState } from 'react'
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { ICON, RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { canClearSecret, KEEP_SECRET, secretInputText, secretStatus, typedSecret, type SecretChange, type SecretStatus } from './secret-field-model.js'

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
  const { t } = useTranslation()
  const [reveal, setReveal] = useState(false)
  const clearing = change.kind === 'clear'
  return (
    <SecretInput
      label={label}
      status={secretStatus(isSet, change)}
      text={secretInputText(change)}
      secure={!reveal}
      placeholder={isSet ? '••••••••' : t('v2.kit.secret.placeholder', { defaultValue: 'Enter a value' })}
      disabled={disabled}
      hidden={clearing}
      onChangeText={(text) => onChange(typedSecret(text))}
      {...(change.kind === 'set' ? { eye: { shown: reveal, busy: false, onPress: () => setReveal((r) => !r) } } : {})}
      {...(canClearSecret(isSet, change) ? { onClear: () => onChange({ kind: 'clear' }) } : {})}
      {...(clearing ? { onUndo: () => onChange(KEEP_SECRET) } : {})}
      {...(error !== undefined ? { error } : {})}
      {...(testID !== undefined ? { testID } : {})}
    />
  )
}

export interface SecretInputProps {
  readonly label: string
  readonly description?: string | undefined
  /** In a form of settings rows: the label, the sentence and the box are those of the other fields of the card. */
  readonly inForm?: boolean
  readonly status: SecretStatus
  readonly text: string
  /** Drawn as dots, and read as such by a screen reader. */
  readonly secure: boolean
  readonly placeholder: string
  readonly onChangeText: (text: string) => void
  readonly eye?: { readonly shown: boolean; readonly busy: boolean; readonly onPress: () => void }
  readonly onClear?: () => void
  readonly onUndo?: () => void
  /** No box: the value is to be removed and there is nothing to type into. */
  readonly hidden?: boolean
  readonly autoComplete?: 'off' | 'new-password'
  readonly error?: string
  readonly disabled?: boolean
  readonly testID?: string
}

/** The box of a secret, drawn: what it holds and whether it is readable are the caller's. */
export function SecretInput({ label, description, inForm = false, status, text, secure, placeholder, onChangeText, eye, onClear, onUndo, hidden = false, autoComplete = 'off', error, disabled = false, testID }: SecretInputProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const statusColor = status === 'set' ? colors.success : status === 'will-clear' ? colors.danger : colors.foregroundMuted
  return (
    <View style={styles.field}>
      <View style={styles.head}>
        <Text style={[styles.label, inForm ? styles.formLabel : null, { color: colors.foreground }]}>{label}</Text>
        <Text testID={testID !== undefined ? `${testID}-status` : undefined} style={[styles.status, { color: statusColor }]}>{t(`v2.kit.secret.${status}`)}</Text>
      </View>
      {description !== undefined && description !== '' ? <Text style={[styles.description, inForm ? styles.formDescription : null, { color: colors.foregroundSubtle }]}>{description}</Text> : null}
      {hidden ? null : (
        <View style={[styles.inputRow, { backgroundColor: inForm ? colors.background : colors.surface, borderColor: error !== undefined ? colors.danger : colors.border }]}>
          <TextInput
            testID={testID}
            value={text}
            onChangeText={onChangeText}
            secureTextEntry={secure}
            editable={!disabled}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            autoComplete={autoComplete}
            textContentType="none"
            importantForAutofill="no"
            // Android's keyboard learns the words of an unmasked field unless it is told this is a password.
            {...(!secure && Platform.OS === 'android' ? { keyboardType: 'visible-password' as const } : {})}
            placeholder={placeholder}
            placeholderTextColor={colors.foregroundSubtle}
            accessibilityLabel={label}
            style={[styles.input, { color: colors.foreground }]}
          />
          {eye !== undefined ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={eye.shown ? t('v2.kit.secret.hide', { defaultValue: 'Hide' }) : t('v2.kit.secret.show', { defaultValue: 'Show' })}
              accessibilityState={{ busy: eye.busy }}
              hitSlop={SPACING.lg}
              onPress={eye.onPress}
            >
              {eye.busy ? <ActivityIndicator size="small" color={colors.foregroundMuted} /> : eye.shown ? <EyeOff size={ICON.md} color={colors.foregroundMuted} /> : <Eye size={ICON.md} color={colors.foregroundMuted} />}
            </Pressable>
          ) : null}
        </View>
      )}
      {onClear !== undefined || onUndo !== undefined ? (
        <View style={styles.actions}>
          {onClear !== undefined ? (
            <Pressable accessibilityRole="button" disabled={disabled} onPress={onClear}>
              <Text style={[styles.action, { color: colors.danger }]}>{t('v2.kit.secret.clear', { defaultValue: 'Clear' })}</Text>
            </Pressable>
          ) : null}
          {onUndo !== undefined ? (
            <Pressable accessibilityRole="button" onPress={onUndo}>
              <Text style={[styles.action, { color: colors.primary }]}>{t('v2.kit.secret.undo', { defaultValue: 'Undo' })}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {error !== undefined ? <Text accessibilityRole="alert" style={[styles.error, { color: colors.danger }]}>{error}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  field: { gap: SPACING.md },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: SPACING.lg },
  label: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  status: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  description: { fontSize: TYPOGRAPHY.size.sm },
  formLabel: { fontSize: TYPOGRAPHY.size.lg },
  formDescription: { fontSize: TYPOGRAPHY.size.md },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingHorizontal: SPACING.lg, borderRadius: RADIUS.lg, borderWidth: 1 },
  input: { flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.size.md, paddingVertical: SPACING.lg },
  actions: { flexDirection: 'row', gap: SPACING.xl },
  action: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.bold },
  error: { fontSize: TYPOGRAPHY.size.sm },
})
