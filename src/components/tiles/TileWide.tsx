/** TileWide (variant E) — TileMedium laid out horizontally: glyph, text, the pills with room, the action at the end. */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING } from '../../theme/tokens.js'
import { tileAccessibilityLabel } from './tile-model.js'
import { TileGlyph } from './TileGlyph.js'
import { TileActionButton, TilePills, TileText, tileStyles } from './TileParts.js'
import type { TileProps } from './tile-types.js'

const WIDE_GLYPH = 36

export function TileWide({ visual, title, subtitle, action, pills, testID }: TileProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View testID={testID} accessible accessibilityLabel={tileAccessibilityLabel(title, subtitle)} style={[tileStyles.card, styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <TileGlyph visual={visual} size={WIDE_GLYPH} />
      <View style={styles.text}><TileText title={title} line={subtitle} /></View>
      <View style={styles.pills}><TilePills pills={pills} /></View>
      <TileActionButton action={action} />
    </View>
  )
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg, minWidth: 0 },
  text: { flex: 1, minWidth: 0 },
  pills: { flexShrink: 1, minWidth: 0 },
})
