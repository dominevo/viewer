/** The muted explanatory line under a control, inside a rule-editor `Section`. */
import React from 'react'
import { Text } from 'react-native'
import { useTheme } from '../../../../theme/theme-provider.js'
import { SPACING } from '../../../../theme/tokens.js'

interface HintProps {
  readonly text: string
  readonly last?: boolean
  /** `warning`: what is set here is not honoured as things stand. */
  readonly tone?: 'muted' | 'warning'
}

/** The muted explanatory line under a control, inside its `Section`. */
export function Hint({ text, last = false, tone = 'muted' }: HintProps) {
  const { colors } = useTheme()
  return (
    <Text
      style={{
        color: tone === 'warning' ? colors.warning : colors.foregroundSubtle,
        fontSize: 12,
        lineHeight: 17,
        paddingHorizontal: SPACING.xl,
        paddingTop: SPACING.xs,
        paddingBottom: last ? SPACING.lg : SPACING.md,
      }}
    >
      {text}
    </Text>
  )
}
