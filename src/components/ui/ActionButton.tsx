/**
 * ActionButton — one tile of an action row: the icon above its label, equal width with its siblings,
 * at least 44 pt high (the platform touch floor). `danger` paints it with the danger colour; `disabled`
 * dims it and refuses the press; `busy` puts a spinner in place of the icon. `inline` is a tile alone in its row. Promoted from the notifications app's local button (planning#1289).
 */
import React from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import type { LucideIcon } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { CONTROL, RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'

export interface ActionButtonProps {
  readonly label: string
  readonly icon: LucideIcon
  readonly onPress: () => void
  readonly disabled?: boolean
  readonly danger?: boolean
  /** Running: a spinner in place of the glyph, no second press. */
  readonly busy?: boolean
  /** The icon beside the label, for a button alone in its row. */
  readonly inline?: boolean
  /** Layout only. */
  readonly style?: StyleProp<ViewStyle>
  readonly testID?: string
}

const ICON_SIZE = 18

export function ActionButton({ label, icon: Icon, onPress, disabled = false, danger = false, busy = false, inline = false, style, testID }: ActionButtonProps): React.JSX.Element {
  const { colors } = useTheme()
  const ink = disabled ? colors.foregroundDisabled : danger ? colors.danger : colors.foreground
  const inert = disabled || busy
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={busy ? { disabled: inert, busy } : { disabled }}
      aria-disabled={inert}
      {...(busy ? { 'aria-busy': true } : {})}
      disabled={inert}
      onPress={onPress}
      testID={testID}
      style={[styles.tile, { backgroundColor: colors.surface, borderColor: colors.border }, style]}
    >
      <View style={inline ? styles.innerInline : styles.inner}>
        {busy ? <ActivityIndicator size="small" color={ink} style={styles.spinner} /> : <Icon size={ICON_SIZE} color={ink} />}
        <Text style={[styles.label, inline ? styles.labelInline : null, { color: ink }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.85}>
          {label}
        </Text>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  tile: { flex: 1, minWidth: 0, minHeight: CONTROL.lg, borderWidth: 1, borderRadius: RADIUS.md, justifyContent: 'center' },
  inner: { alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.md, paddingHorizontal: SPACING.xs },
  innerInline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.md, paddingVertical: SPACING.md, paddingHorizontal: SPACING.lg },
  // As tall as the glyph it stands for: the tile does not change height when it starts.
  spinner: { width: ICON_SIZE, height: ICON_SIZE },
  // A label is never cut: it wraps to two lines (a word never breaks) and, on a device, steps down a little.
  label: { fontSize: TYPOGRAPHY.size.xs, fontWeight: TYPOGRAPHY.weight.medium, textAlign: 'center' },
  labelInline: { flexShrink: 1, fontSize: TYPOGRAPHY.size.md },
})
