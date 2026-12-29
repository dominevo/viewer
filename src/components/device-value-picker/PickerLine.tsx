import React from 'react'
import { Text } from 'react-native'

import { useTheme } from '../../theme/theme-provider.js'

export interface PickerLineProps {
  readonly text: string
  readonly warning?: boolean
}

/** A one-line hint or warning under or beside a picker. */
export function PickerLine({ text, warning }: PickerLineProps) {
  const { colors } = useTheme()
  return (
    <Text
      style={{
        color: warning ? colors.warning : colors.foregroundSubtle,
        fontSize: 12,
        lineHeight: 16,
      }}
    >
      {text}
    </Text>
  )
}
