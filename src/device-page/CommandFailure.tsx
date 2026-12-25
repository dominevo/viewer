/** Why the last command of ONE control was refused, in the hub's own words, right under that control. */
import React from 'react'
import { StyleSheet, Text } from 'react-native'

import { useTheme } from '../theme/theme-provider.js'
import { TYPOGRAPHY } from '../theme/tokens.js'
import type { PageCommands } from './use-page-commands.js'

export function CommandFailure({ id, commands }: { readonly id: string; readonly commands: PageCommands }): React.JSX.Element | null {
  const { colors } = useTheme()
  if (commands.failed === null || commands.failed.id !== id || commands.runningId === id) return null
  return (
    <Text accessibilityRole="alert" testID={`device-page-failed-${id}`} style={[styles.text, { color: colors.danger }]}>
      {commands.failed.reason}
    </Text>
  )
}

const styles = StyleSheet.create({ text: { fontSize: TYPOGRAPHY.size.sm } })
