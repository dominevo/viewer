/** The top of a device page: a large icon tile, lit in the device's tone while it is on, and the state in large words. */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { tilePaint } from '../device-levels/row-paint.js'
import type { DeviceTone } from '../hero/device-tone.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY } from '../theme/tokens.js'

export const HEADLINE_TILE = 60
export const HEADLINE_GLYPH = 28

export interface PageHeadlineProps {
  readonly icon: (ink: string) => React.ReactNode
  readonly tone: DeviceTone
  readonly lit: boolean
  readonly offline: boolean
  readonly title: string
  readonly subtitle: string
  /** Why the device failed, in its own words. */
  readonly problem?: string | null
}

export function PageHeadline({ icon, tone, lit, offline, title, subtitle, problem = null }: PageHeadlineProps): React.JSX.Element {
  const { colors } = useTheme()
  const paint = tilePaint({ tone, lit, offline }, colors)
  return (
    <View style={styles.row} testID="device-page-headline">
      <View testID="device-page-tile" style={[styles.tile, { backgroundColor: paint.background }]}>
        {icon(paint.foreground)}
      </View>
      <View style={styles.words}>
        <Text style={[styles.title, TABULAR, { color: offline ? colors.foregroundMuted : colors.foreground }]} numberOfLines={2}>
          {title}
        </Text>
        {subtitle === '' ? null : <Text style={[styles.subtitle, { color: colors.foregroundMuted }]}>{subtitle}</Text>}
        {problem === null ? null : (
          <Text accessibilityRole="alert" testID="device-page-problem" style={[styles.subtitle, { color: colors.danger }]}>
            {problem}
          </Text>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xl },
  tile: { width: HEADLINE_TILE, height: HEADLINE_TILE, borderRadius: RADIUS.xl, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, minWidth: 0, gap: SPACING.xs },
  title: { fontSize: TYPOGRAPHY.size.xxl, fontWeight: TYPOGRAPHY.weight.bold },
  subtitle: { fontSize: TYPOGRAPHY.size.md },
})
