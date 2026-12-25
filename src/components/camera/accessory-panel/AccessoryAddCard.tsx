/** The last row of the list while it is edited: a dashed card that adds a device of the hub to it. */
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { COMPACT_GLYPH, compactRow } from '../../../device-levels/compact-row.js'
import { Plus } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { accentInk } from '../../../theme/tokens.js'

export function AccessoryAddCard({ onPress }: { readonly onPress: () => void }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors, mode } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('v2.accessoryPanel.addAction')}
      testID="device-edit-add"
      style={[compactRow.card, styles.card, { borderColor: colors.border, backgroundColor: colors.background }]}
    >
      <View style={[compactRow.tile, { backgroundColor: colors.surfaceHover }]}>
        <Plus size={COMPACT_GLYPH} color={accentInk(mode)} />
      </View>
      <Text style={[compactRow.text, compactRow.name, { color: accentInk(mode) }]} numberOfLines={1}>
        {t('v2.accessoryPanel.addAction')}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({ card: { borderStyle: 'dashed' } })
