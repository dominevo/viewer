/** KeyValueCard — a titled card of label / value rows (versions, uptime, addresses). A missing value is the dash, never `0`. */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { kitIconFor } from '../../plugins/kit-shell.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY } from '../../theme/tokens.js'
import { mono } from './mono-font.js'
import { statParts, type StatValue } from './stat-model.js'

export interface KeyValueItem {
  readonly key: string
  readonly label: string
  readonly value: StatValue
  readonly unit?: string
  /** Monospace: an id, a hash, an address. */
  readonly mono?: boolean
  /** Host API 6: a glyph before the label, any key of the icon catalog. */
  readonly icon?: string
}

export interface KeyValueCardProps {
  readonly title?: string
  readonly items: readonly KeyValueItem[]
  readonly testID?: string
}

export function KeyValueCard({ title, items, testID }: KeyValueCardProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View testID={testID} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {title !== undefined ? <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>{title}</Text> : null}
      {items.map((item, i) => {
        const parts = statParts(item.value, item.unit)
        const Lead = item.icon === undefined ? null : kitIconFor(item.icon)
        return (
          <View
            key={item.key}
            accessible
            accessibilityLabel={`${item.label}: ${parts.unit === null ? parts.text : `${parts.text} ${parts.unit}`}`}
            style={[styles.row, i > 0 ? { borderTopColor: colors.borderSubtle, borderTopWidth: StyleSheet.hairlineWidth } : null]}
          >
            <View style={styles.labelCell}>
              {Lead !== null ? <Lead size={14} color={colors.foregroundMuted} /> : null}
              <Text style={[styles.label, { color: colors.foregroundMuted }]} numberOfLines={1}>{item.label}</Text>
            </View>
            <Text
              selectable
              style={[styles.value, TABULAR, item.mono === true ? mono() : null, { color: parts.missing ? colors.foregroundSubtle : colors.foreground }]}
            >
              {parts.unit === null ? parts.text : `${parts.text} ${parts.unit}`}
            </Text>
          </View>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { borderRadius: RADIUS.xl, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md },
  title: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold, paddingVertical: SPACING.md },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: SPACING.xl, paddingVertical: SPACING.lg },
  labelCell: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexShrink: 0 },
  label: { fontSize: TYPOGRAPHY.size.md },
  value: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium, flexShrink: 1, textAlign: 'right' },
})
