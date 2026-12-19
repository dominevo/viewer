/**
 * HoldToTalkButton — the press-and-hold control of an Intercom row. It reports the finger going down and up; the
 * state machine in `intercom-model` decides what that means. Not pressable when the row is not `ready`.
 */
import React from 'react'
import { Pressable, StyleSheet, Text } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Mic } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'

export interface HoldToTalkButtonProps {
  readonly name: string
  readonly active: boolean
  readonly disabled: boolean
  readonly onPressIn: () => void
  readonly onPressOut: () => void
  readonly testID?: string
}

export function HoldToTalkButton({ name, active, disabled, onPressIn, onPressOut, testID }: HoldToTalkButtonProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const label = t('v2.intercom.holdToTalk')
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${name}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={[
        styles.button,
        { backgroundColor: active ? colors.primaryFill : colors.surfaceHover, opacity: disabled ? 0.5 : 1 },
      ]}
    >
      <Mic size={18} color={active ? colors.primaryOn : colors.foreground} />
      <Text style={{ color: active ? colors.primaryOn : colors.foreground, fontSize: TYPOGRAPHY.size.sm }}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.pill,
    minHeight: 44,
  },
})
