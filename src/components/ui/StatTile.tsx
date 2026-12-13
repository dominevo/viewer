/**
 * StatTile — one number with its label: CPU, RAM, a version, an uptime. A missing value is the dash
 * (`—`), never `0` (`stat-model.ts`). An optional trend shows the change since the last reading;
 * `children` hosts a `Sparkline` under the number.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { ArrowDown, ArrowUp, Minus, type LucideIcon } from '../../lib/icons.js'
import { kitIconFor } from '../../plugins/kit-shell.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY, type ColorTokens } from '../../theme/tokens.js'
import { statParts, statSpoken, trendLook, type StatFormat, type StatTrend, type StatValue, type TrendLook } from './stat-model.js'

export interface StatTileProps {
  readonly label: string
  readonly value: StatValue
  readonly unit?: string
  readonly format?: StatFormat
  readonly trend?: StatTrend
  /** Host API 6: a glyph before the label, any key of the icon catalog. */
  readonly icon?: string
  readonly children?: React.ReactNode
  readonly testID?: string
}

const TREND_ICON: Readonly<Record<TrendLook['direction'], LucideIcon>> = { up: ArrowUp, down: ArrowDown, flat: Minus }

function trendColor(colors: ColorTokens, tone: TrendLook['tone']): string {
  return tone === 'good' ? colors.success : tone === 'bad' ? colors.danger : colors.foregroundMuted
}

export function StatTile({ label, value, unit, format, trend, icon, children, testID }: StatTileProps): React.JSX.Element {
  const { colors } = useTheme()
  const parts = statParts(value, unit, format)
  const look = parts.missing ? null : trendLook(trend)
  const Lead = icon === undefined ? null : kitIconFor(icon)
  const Arrow = look === null ? null : TREND_ICON[look.direction]
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={`${label}: ${statSpoken(value, unit, format)}${look !== null ? `, ${look.text}` : ''}`}
      style={[styles.tile, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View style={styles.labelRow}>
        {Lead !== null ? <Lead size={14} color={colors.foregroundMuted} /> : null}
        <Text numberOfLines={1} style={[styles.label, { color: colors.foregroundMuted }]}>{label}</Text>
      </View>
      <View style={styles.valueRow}>
        <Text numberOfLines={1} style={[styles.value, TABULAR, { color: parts.missing ? colors.foregroundSubtle : colors.foreground }]}>{parts.text}</Text>
        {parts.unit !== null ? <Text style={[styles.unit, { color: colors.foregroundMuted }]}>{parts.unit}</Text> : null}
      </View>
      {look !== null && Arrow !== null ? (
        <View style={styles.trend}>
          <Arrow size={12} color={trendColor(colors, look.tone)} />
          <Text style={[styles.trendText, TABULAR, { color: trendColor(colors, look.tone) }]}>{look.text}</Text>
        </View>
      ) : null}
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  tile: { flex: 1, minWidth: 0, padding: SPACING.lg, gap: SPACING.sm, borderRadius: RADIUS.xl, borderWidth: StyleSheet.hairlineWidth },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minWidth: 0 },
  label: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium, flexShrink: 1 },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: SPACING.sm },
  value: { fontSize: TYPOGRAPHY.size.lg * 1.5, fontWeight: TYPOGRAPHY.weight.bold },
  unit: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  trend: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  trendText: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
})
