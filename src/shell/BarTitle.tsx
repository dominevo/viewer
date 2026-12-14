/**
 * BarTitle — the title block of a bar: a title, a quieter line under it, and (host API 9) an optional
 * count badge and a press. One piece for the shell bar and the row toolbar, so they cannot drift.
 */
import React, { useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { hapticTap } from '../lib/haptics.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY, type ColorTokens } from '../theme/tokens.js'
import { titleBadgeText } from './bar-title-model.js'

export interface BarTitleProps {
  readonly title?: string
  /** A second, quieter line under the title. */
  readonly subtitle?: string
  /** Host API 9: a count after the title (hosts open, items waiting). */
  readonly badge?: number | null
  /** Host API 9: the title is a button (a picker, a switcher). */
  readonly onPress?: () => void
  readonly testID?: string
}

export function BarTitle({ title, subtitle, badge, onPress, testID }: BarTitleProps): React.JSX.Element {
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  const count = titleBadgeText(badge)
  const label = title ?? ''
  const content = (
    <>
      <View style={styles.titleRow}>
        <Text style={styles.title} numberOfLines={1} accessibilityRole={onPress === undefined ? 'header' : undefined}>
          {title}
        </Text>
        {count === null ? null : (
          <View style={styles.badge} testID={testID === undefined ? undefined : `${testID}-badge`}>
            <Text style={[styles.badgeText, TABULAR]}>{count}</Text>
          </View>
        )}
      </View>
      {subtitle ? (
        <Text style={styles.subtitle} numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
    </>
  )
  if (onPress === undefined) return <View style={styles.titleBlock} testID={testID}>{content}</View>
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={count === null ? label : `${label}, ${count}`}
      hitSlop={SPACING.sm}
      onPress={() => {
        hapticTap()
        onPress()
      }}
      style={styles.titleBlock}
    >
      {content}
    </Pressable>
  )
}

const createStyles = (colors: ColorTokens) =>
  StyleSheet.create({
    titleBlock: { flex: 1, minWidth: 0 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minWidth: 0 },
    title: { flexShrink: 1, color: colors.foreground, fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.bold },
    subtitle: { color: colors.foregroundSubtle, fontSize: TYPOGRAPHY.size.sm },
    badge: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs, borderRadius: RADIUS.pill, backgroundColor: colors.surface },
    badgeText: { color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.bold },
  })
