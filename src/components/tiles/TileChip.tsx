/** TileChip (variant B) — a 20 pt glyph and the device's name on one line. */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { tileAccessibilityLabel, TILE_TRUNCATE } from './tile-model.js'
import { TileGlyph } from './TileGlyph.js'
import type { TileProps } from './tile-types.js'

const CHIP_GLYPH = 20

export function TileChip({ visual, title, subtitle, testID }: Pick<TileProps, 'visual' | 'title' | 'subtitle' | 'testID'>): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View testID={testID} accessible accessibilityLabel={tileAccessibilityLabel(title, subtitle)} style={styles.chip}>
      {/* At 20 pt the badge is a dot nobody can read, so a chip omits it; the name carries the meaning. */}
      <TileGlyph visual={{ ...visual, badge: undefined }} size={CHIP_GLYPH} />
      <Text {...TILE_TRUNCATE} style={[styles.name, { color: colors.foreground }]}>{title}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minWidth: 0 },
  name: { flexShrink: 1, fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
})
