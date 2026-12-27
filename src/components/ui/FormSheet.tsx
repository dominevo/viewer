/**
 * FormSheet — create / edit in a `SheetModal`: labelled fields, an error under each, Cancel and
 * Submit (busy while saving). Controlled: the caller owns the draft (`values`, `secrets`) and the
 * hub's per-field errors. A `secret` field is a `SecretField` (never shows what is stored).
 */
import React from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { ConfirmFooter } from './Button.js'
import { SelectRow } from './SelectRow.js'
import { ToggleRow } from './ToggleRow.js'
import { canSubmit, fieldErrors, readFormBoolean, formBoolean, type FieldError, type FormDraft, type FormFieldSpec } from './form-sheet-model.js'
import { KeyboardAwareScrollView } from './KeyboardInset.js'
import type { SecretChange } from './secret-field-model.js'
import { SecretField } from './SecretField.js'
import { SheetHeader } from './SheetHeader.js'
import { SheetModal } from './SheetModal.js'

export interface FormSheetProps {
  readonly visible: boolean
  readonly title: string
  /** Host API 6: read-only explanatory text above the fields. */
  readonly note?: string
  readonly fields: readonly FormFieldSpec[]
  readonly values: Readonly<Record<string, string>>
  readonly secrets?: Readonly<Record<string, SecretChange>>
  readonly onChange: (id: string, value: string) => void
  readonly onSecretChange?: (id: string, change: SecretChange) => void
  /** Hub-side errors by field id (shown over the client-side ones). */
  readonly serverErrors?: Readonly<Record<string, string>>
  readonly submitLabel?: string
  readonly busy?: boolean
  readonly onSubmit: () => void
  readonly onCancel: () => void
  readonly testID?: string
}

export function FormSheet(props: FormSheetProps): React.JSX.Element {
  const { visible, title, note, fields, values, secrets = {}, onChange, onSecretChange, serverErrors, submitLabel, busy = false, onSubmit, onCancel, testID } = props
  const insets = useSafeAreaInsets()
  const { colors } = useTheme()
  const { t } = useTranslation()
  const draft: FormDraft = { values, secrets }
  const errors = fieldErrors(fields, draft, serverErrors)
  const errorText = (e: FieldError | undefined): string | undefined =>
    e === undefined ? undefined : e.kind === 'required' ? t('v2.kit.form.required', { defaultValue: 'Required' }) : e.message
  return (
    <SheetModal visible={visible} onClose={onCancel} testID={testID} sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]}>
      <SheetHeader title={title} {...(busy ? {} : { onClose: onCancel })} />
      <KeyboardAwareScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {note !== undefined && note !== '' ? <Text style={[styles.note, { color: colors.foregroundMuted }]}>{note}</Text> : null}
        {fields.map((field) => {
          const message = errorText(errors[field.id])
          if (field.kind === 'note') {
            return (
              <Text key={field.id} testID={`${testID ?? 'form'}-${field.id}`} style={[styles.note, { color: colors.foregroundMuted }]}>
                {field.text ?? field.label}
              </Text>
            )
          }
          if (field.kind === 'boolean') {
            return (
              <ToggleRow
                key={field.id}
                label={field.label}
                {...(field.help !== undefined ? { description: field.help } : {})}
                value={readFormBoolean(values[field.id])}
                onValueChange={(next) => onChange(field.id, formBoolean(next))}
                disabled={busy}
                switchTestID={`${testID ?? 'form'}-${field.id}`}
                switchAccessibilityLabel={field.label}
                last
              />
            )
          }
          if (field.kind === 'select') {
            const choices = (field.options ?? []).map((o) => ({ value: o.value, label: o.label }))
            // Nothing chosen yet: say so (the row would otherwise show the first option as if picked).
            const current = values[field.id] ?? ''
            const options = choices.some((o) => o.value === current) ? choices : [{ value: current, label: field.placeholder ?? '—' }, ...choices]
            return (
              <View key={field.id} style={styles.field}>
                {options.length === 0 ? null : (
                  <SelectRow
                    label={field.required === true ? `${field.label} *` : field.label}
                    options={options}
                    value={values[field.id] ?? ''}
                    onChange={(next) => onChange(field.id, next)}
                    last
                  />
                )}
                {message !== undefined ? (
                  <Text accessibilityRole="alert" style={[styles.error, { color: colors.danger }]}>{message}</Text>
                ) : field.help !== undefined ? (
                  <Text style={[styles.help, { color: colors.foregroundMuted }]}>{field.help}</Text>
                ) : null}
              </View>
            )
          }
          if (field.kind === 'secret') {
            return (
              <SecretField
                key={field.id}
                label={field.label}
                isSet={field.isSet === true}
                change={secrets[field.id] ?? { kind: 'keep' }}
                onChange={(c) => onSecretChange?.(field.id, c)}
                {...(message !== undefined ? { error: message } : {})}
                disabled={busy}
                testID={`${testID ?? 'form'}-${field.id}`}
              />
            )
          }
          return (
            <View key={field.id} style={styles.field}>
              <Text style={[styles.label, { color: colors.foreground }]}>{field.required === true ? `${field.label} *` : field.label}</Text>
              <TextInput
                testID={`${testID ?? 'form'}-${field.id}`}
                value={values[field.id] ?? ''}
                onChangeText={(v) => onChange(field.id, v)}
                editable={!busy}
                multiline={field.kind === 'multiline'}
                keyboardType={field.kind === 'number' ? 'numeric' : 'default'}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder={field.placeholder}
                placeholderTextColor={colors.foregroundSubtle}
                accessibilityLabel={field.label}
                style={[
                  styles.input,
                  field.kind === 'multiline' ? styles.multiline : null,
                  { color: colors.foreground, backgroundColor: colors.surface, borderColor: message !== undefined ? colors.danger : colors.border },
                ]}
              />
              {message !== undefined ? (
                <Text accessibilityRole="alert" style={[styles.error, { color: colors.danger }]}>{message}</Text>
              ) : field.help !== undefined ? (
                <Text style={[styles.help, { color: colors.foregroundMuted }]}>{field.help}</Text>
              ) : null}
            </View>
          )
        })}
      </KeyboardAwareScrollView>
      <ConfirmFooter
        cancelLabel={t('common.cancel')}
        onCancel={onCancel}
        cancelDisabled={busy}
        confirmLabel={submitLabel ?? t('common.save')}
        onConfirm={onSubmit}
        confirmDisabled={!canSubmit(errors, busy)}
        busy={busy}
      />
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  sheet: { padding: SPACING.xl, gap: SPACING.lg },
  body: { gap: SPACING.xl, paddingVertical: SPACING.lg },
  field: { gap: SPACING.md },
  note: { fontSize: TYPOGRAPHY.size.md },
  label: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  input: { fontSize: TYPOGRAPHY.size.md, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.lg, borderRadius: RADIUS.lg, borderWidth: 1 },
  multiline: { minHeight: 96, textAlignVertical: 'top' },
  error: { fontSize: TYPOGRAPHY.size.sm },
  help: { fontSize: TYPOGRAPHY.size.sm },
})
