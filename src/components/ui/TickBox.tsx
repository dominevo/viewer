/** TickBox — the square of a multiple choice, filled with the accent and ticked when chosen. A mark only: the row around it is the control. */
import React from 'react'
import { StyleSheet, View } from 'react-native'

import { Check } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { ICON, RADIUS } from '../../theme/tokens.js'

export interface TickBoxProps {
  readonly checked: boolean
  /** The empty square in the hairline colour, on an elevated sheet; default a stronger edge, which a row's surface needs to show it at all. */
  readonly quiet?: boolean
  readonly testID?: string
}

export function TickBox({ checked, quiet = false, testID }: TickBoxProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View testID={testID} style={[styles.box, { borderColor: checked ? colors.primary : quiet ? colors.border : colors.foregroundSubtle, backgroundColor: checked ? colors.primary : undefined }]}>
      {checked ? <Check size={ICON.md} color={colors.primaryForeground} /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  box: { width: 22, height: 22, borderRadius: RADIUS.sm, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
})
