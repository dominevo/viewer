/** The bordered card of a device page, its muted title, and a line of it: a label with a bold value. */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY } from '../theme/tokens.js'

export function PageCard({ title, children, testID }: { readonly title?: string; readonly children: React.ReactNode; readonly testID?: string }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View testID={testID} style={[styles.card, { backgroundColor: colors.background, borderColor: colors.border }]}>
      {title === undefined ? null : (
        <Text accessibilityRole="header" style={[styles.title, { color: colors.foregroundMuted }]}>
          {title}
        </Text>
      )}
      {children}
    </View>
  )
}

/** `value` null = the device has not reported it: a dash, never a zero. Empty = there is only the label to say. */
export function ValueLine({ label, value }: { readonly label: string; readonly value: string | null }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.line} accessible accessibilityLabel={value === '' ? label : `${label}: ${value ?? '—'}`}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <Text style={[styles.value, TABULAR, { color: value === null ? colors.foregroundSubtle : colors.foreground }]}>{value ?? '—'}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: RADIUS.xl, padding: SPACING.xl, gap: SPACING.lg },
  title: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: SPACING.xl },
  label: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.regular, flexShrink: 1 },
  value: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold, flexShrink: 1, textAlign: 'right' },
})
