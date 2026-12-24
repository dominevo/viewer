/**
 * IconGroup — neutral icon buttons joined at the right of a compact row, painted like the Row's own actions
 * (`RowActions`): for commands that are not a device's (reorder, hide, restart, power). Each one is 36 pt drawn and
 * 44 pt to the touch. A button that is not available is dimmed; the one whose command is running shows it.
 */
import React from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'

import { hapticTap } from '../lib/haptics.js'
import type { LucideIcon } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { ICON } from '../theme/tokens.js'
import { compactActions, DISABLED_OPACITY } from './RowActions.js'

export interface IconGroupButton {
  readonly key: string
  readonly icon: LucideIcon
  readonly label: string
  readonly onPress: () => void
  readonly disabled?: boolean
  /** Its command is running: a spinner in place of the icon, and no second press. */
  readonly busy?: boolean
  /** The ink of a command that takes something away. */
  readonly tint?: string
  readonly testID?: string
}

export interface IconGroupProps {
  readonly buttons: readonly IconGroupButton[]
}

export function IconGroup({ buttons }: IconGroupProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={[compactActions.group, { backgroundColor: colors.surfaceHover }]}>
      {buttons.map(({ key, icon: Icon, label, onPress, disabled = false, busy = false, tint, testID }) => {
        const ink = tint ?? colors.foreground
        const off = disabled || busy
        return (
          <Pressable
            key={key}
            disabled={off}
            onPress={() => {
              hapticTap()
              onPress()
            }}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: off, busy }}
            testID={testID}
            style={[compactActions.touchCompact, disabled && !busy ? { opacity: DISABLED_OPACITY } : null]}
          >
            {busy ? <ActivityIndicator size="small" color={ink} /> : <Icon size={ICON.md} color={ink} />}
          </Pressable>
        )
      })}
    </View>
  )
}
