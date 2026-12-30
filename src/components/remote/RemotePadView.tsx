/**
 * What a remote pad draws: the keys, or what stands in their place, and what the last press failed with. It reads
 * nothing: `RemotePad` feeds it from the hub, the design gallery from fixtures. It brings no sheet, title or scroll.
 */
import React from 'react'
import { StyleSheet, Text } from 'react-native'
import { useTheme } from '../../theme/theme-provider.js'
import { TYPOGRAPHY } from '../../theme/tokens.js'
import { RemoteKeyPad, type RemoteKeyPadProps } from './RemoteKeyPad.js'

export interface RemotePadViewProps extends Omit<RemoteKeyPadProps, 'layout'> {
  /** `null`: there are no keys to draw, `empty` stands in their place. */
  readonly layout: RemoteKeyPadProps['layout'] | null
  readonly empty: React.ReactNode
  /** The sentence of a press that did not land. */
  readonly failureText: string | null
}

export function RemotePadView({ layout, empty, failureText, ...keys }: RemotePadViewProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <>
      {layout === null ? empty : <RemoteKeyPad layout={layout} {...keys} />}
      {failureText === null ? null : (
        <Text accessibilityRole="alert" style={[styles.note, { color: colors.danger }]}>
          {failureText}
        </Text>
      )}
    </>
  )
}

/** A sentence where the keys would be. */
export function RemoteNote({ text }: { readonly text: string }): React.JSX.Element {
  const { colors } = useTheme()
  return <Text style={[styles.note, { color: colors.foregroundMuted }]}>{text}</Text>
}

const styles = StyleSheet.create({
  note: { fontSize: TYPOGRAPHY.size.sm, textAlign: 'center' },
})
