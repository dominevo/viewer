/** TileMedium (variant D) — the card: glyph, name, state, up to two pills and the primary action. */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING } from '../../theme/tokens.js'
import { TileGlyph } from './TileGlyph.js'
import { TileActionButton, TilePills, TileText, tileStyles } from './TileParts.js'
import type { TileProps } from './tile-types.js'

const MEDIUM_GLYPH = 36

export function TileMedium({ visual, title, subtitle, action, pills, testID }: TileProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View testID={testID} style={[tileStyles.card, styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <TileGlyph visual={visual} size={MEDIUM_GLYPH} />
      <TileText title={title} line={subtitle} grouped />
      <TilePills pills={pills} />
      <TileActionButton action={action} />
    </View>
  )
}

const styles = StyleSheet.create({
  card: { gap: SPACING.md, alignItems: 'flex-start', minWidth: 0 },
})
