import React from 'react'
import { StyleSheet, Text } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useTheme } from '../../../theme/theme-provider.js'
import { TYPOGRAPHY } from '../../../theme/tokens.js'

/** How many values the slot just picked had no room for; nothing when it took them all. */
export function LeftOutNote({ count }: { readonly count: number }): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  if (count <= 0) return null
  return (
    <Text style={[styles.note, { color: colors.foregroundMuted }]} testID="widget-left-out">
      {t('v2.widgets.create.leftOut', { count })}
    </Text>
  )
}

const styles = StyleSheet.create({ note: { fontSize: TYPOGRAPHY.size.sm } })
