/**
 * TileSmall (variant C) — a 36 pt glyph, the name and one line that is the action when there is one and
 * the state otherwise. The notification grid cell: the whole cell presses the action, rows of 52.
 */
import React from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING } from '../../theme/tokens.js'
import { tileAccessibilityLabel, tileStatusLine, TILE_PRESSED_OPACITY } from './tile-model.js'
import { TileGlyph } from './TileGlyph.js'
import { TileText } from './TileParts.js'
import type { TileProps } from './tile-types.js'

const SMALL_GLYPH = 36
const SMALL_ROW_HEIGHT = 52

export function TileSmall({ visual, title, subtitle, action, testID }: Pick<TileProps, 'visual' | 'title' | 'subtitle' | 'action' | 'testID'>): React.JSX.Element {
  const { colors } = useTheme()
  const line = tileStatusLine(subtitle, action?.label)
  const inert = action === undefined || action.disabled === true || action.busy === true
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={tileAccessibilityLabel(title, subtitle, action?.label)}
      accessibilityState={{ disabled: inert, busy: action?.busy === true }}
      disabled={inert}
      onPress={action?.onPress}
      style={({ pressed }) => [styles.cell, { opacity: pressed ? TILE_PRESSED_OPACITY : 1, backgroundColor: colors.surface }]}
    >
      <View style={styles.glyph}><TileGlyph visual={visual} size={SMALL_GLYPH} /></View>
      <TileText title={title} line={line} accent={action !== undefined && action.label.length > 0} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  cell: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg, minHeight: SMALL_ROW_HEIGHT, paddingHorizontal: SPACING.lg, minWidth: 0, maxWidth: '100%', overflow: 'hidden' },
  glyph: { flexShrink: 0 },
})
