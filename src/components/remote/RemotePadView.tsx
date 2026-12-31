/**
 * What a remote pad draws: the keys, or what stands in their place, and what the last press failed with. It reads
 * nothing: `RemotePad` feeds it from the hub, the design gallery from fixtures. It brings no sheet, title or scroll.
 */
import React from 'react'
import { StyleSheet, Text } from 'react-native'
import { useTheme } from '../../theme/theme-provider.js'
import { TYPOGRAPHY } from '../../theme/tokens.js'
import { RemoteDefaultPad } from './RemoteDefaultPad.js'
import { RemoteKeyPad, REMOTE_SCREEN_MAX_WIDTH, REMOTE_SHEET_MAX_WIDTH, type RemoteKeyPadProps } from './RemoteKeyPad.js'
import { isDefaultLayout, isPowerRole } from './remote-default-pad.js'
import { drawnLayout } from './remote-layout.js'

export interface RemotePadViewProps extends Omit<RemoteKeyPadProps, 'layout' | 'maxWidth'> {
  /** The widest the pad grows, pt. Unsaid: a saved layout stays hand-sized, the default pad fills more. */
  readonly maxWidth?: number
  /** The room there is, pt: the default pad draws what fits it. A saved layout keeps its own size. */
  readonly height?: number
  /** The caller draws the power key itself. */
  readonly hidePower?: boolean
  /** `null`: there are no keys to draw, `empty` stands in their place. */
  readonly layout: RemoteKeyPadProps['layout'] | null
  readonly empty: React.ReactNode
  /** The sentence of a press that did not land. */
  readonly failureText: string | null
}

export function RemotePadView({ layout, empty, failureText, maxWidth, height, hidePower = false, ...keys }: RemotePadViewProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <>
      {layout === null ? (
        empty
      ) : isDefaultLayout(layout) ? (
        <RemoteDefaultPad layout={layout} height={height} hidePower={hidePower} maxWidth={maxWidth ?? REMOTE_SCREEN_MAX_WIDTH} {...keys} />
      ) : (
        <RemoteKeyPad
          layout={drawnLayout(layout, keys.bound, (role) => hidePower && isPowerRole(role))}
          maxWidth={maxWidth ?? REMOTE_SHEET_MAX_WIDTH}
          {...keys}
        />
      )}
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
