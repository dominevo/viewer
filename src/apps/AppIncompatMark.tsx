/**
 * AppIncompatMark — the one marker an app tile wears when its plugin was built for a newer host API
 * than this app implements (planning#1220): a warning glyph on the tile's corner. No "update
 * available" badge exists; this is the only one.
 */
import React from 'react'
import { StyleSheet, View } from 'react-native'

import { TriangleAlert } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'

export const APP_INCOMPAT_MARK_TEST_ID = 'app-incompat-mark'

export function AppIncompatMark({ size = 12 }: { readonly size?: number }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View testID={APP_INCOMPAT_MARK_TEST_ID} pointerEvents="none" style={[styles.mark, { backgroundColor: colors.background }]}>
      <TriangleAlert size={size} color={colors.warning} />
    </View>
  )
}

const styles = StyleSheet.create({
  mark: { position: 'absolute', top: 2, right: 2, borderRadius: 8, padding: 1 },
})
