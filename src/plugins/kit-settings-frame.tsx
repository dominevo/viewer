/** The box of one field of `SettingsSchemaForm`: its label, its sentence, its control, and the line under all but the last. */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'

export function Frame({ label, description, last, children }: { readonly label?: string; readonly description?: string | undefined; readonly last: boolean; readonly children?: React.ReactNode }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={[styles.frame, { borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.borderSubtle }]}>
      {label !== undefined ? <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text> : null}
      {description !== undefined && description !== '' ? <Text style={[styles.hint, { color: colors.foregroundSubtle }]}>{description}</Text> : null}
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { paddingHorizontal: SPACING.xl, paddingVertical: SPACING.lg, gap: SPACING.sm },
  label: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
  hint: { fontSize: TYPOGRAPHY.size.md },
})
