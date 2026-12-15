/** Pieces the larger tile variants share: the name and state text block, the pills and the action. */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { CatalogIcon } from '../CatalogIcon.js'
import { Button } from '../ui/Button.js'
import { capPills, tileAccessibilityLabel, TILE_TRUNCATE } from './tile-model.js'
import type { TileAction, TilePill } from './tile-types.js'

const PILL_ICON = 12

export function TileText({ title, line, accent = false, grouped = false }: { readonly title: string; readonly line: string; readonly accent?: boolean; readonly grouped?: boolean }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    // `grouped`: title and state are ONE screen-reader element, so the sibling action stays focusable on its own.
    <View style={styles.text} accessible={grouped} accessibilityLabel={grouped ? tileAccessibilityLabel(title, line) : undefined}>
      <Text {...TILE_TRUNCATE} style={[styles.title, { color: colors.foreground }]}>{title}</Text>
      <Text {...TILE_TRUNCATE} style={[styles.line, { color: accent ? colors.primary : colors.foregroundMuted }]}>{line}</Text>
    </View>
  )
}

export function TilePills({ pills }: { readonly pills: readonly TilePill[] | undefined }): React.JSX.Element | null {
  const { colors } = useTheme()
  const shown = capPills(pills)
  if (shown.length === 0) return null
  return (
    <View style={styles.pills}>
      {shown.map((p) => (
        <View key={`${p.icon}/${p.text}`} style={[styles.pill, { backgroundColor: colors.surfaceHover }]}>
          <CatalogIcon iconKey={p.icon} size={PILL_ICON} color={colors.foregroundMuted} />
          <Text {...TILE_TRUNCATE} style={[styles.pillText, { color: colors.foregroundMuted }]}>{p.text}</Text>
        </View>
      ))}
    </View>
  )
}

export function TileActionButton({ action }: { readonly action: TileAction | undefined }): React.JSX.Element | null {
  if (action === undefined) return null
  return <Button kind="secondary" label={action.label} onPress={action.onPress} disabled={action.disabled} busy={action.busy} />
}

export const tileStyles = StyleSheet.create({
  card: { borderRadius: RADIUS.xl, padding: SPACING.lg, borderWidth: StyleSheet.hairlineWidth, maxWidth: '100%', overflow: 'hidden' },
})

const styles = StyleSheet.create({
  text: { flexShrink: 1, minWidth: 0, alignSelf: 'stretch' },
  title: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  line: { fontSize: TYPOGRAPHY.size.sm },
  pills: { flexDirection: 'row', gap: SPACING.md, minWidth: 0 },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minWidth: 0, flexShrink: 1,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs, borderRadius: RADIUS.pill,
  },
  pillText: { fontSize: TYPOGRAPHY.size.xs, flexShrink: 1 },
})
