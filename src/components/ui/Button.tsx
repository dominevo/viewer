/**
 * Button / ConfirmFooter — THE text button of the viewer and the Cancel +
 * primary pair that closes an editor or a form.
 *
 * The primary fill is the filled-accent pair `primaryFill` / `primaryOn`: amber under a near-black label, in both
 * themes. The accent as TEXT is `accentInk`, never this fill.
 *
 * `Button` was the sign-in forms' `PanelButton`; the rule, summary, timelapse
 * and alarm editors each drew their own copy of the same Cancel / Save pair
 * with the same paddings. One component now: `kind` primary (accent fill),
 * secondary (outlined) or danger (danger fill); `size` md for a form inside a
 * card, lg for the footer of a page-long editor; `busy` shows a spinner beside
 * the label and refuses a second press. `neutral` is the quiet filled button of a
 * device page, `xl` its height; `paint` gives a primary the device's own tone.
 */
import React from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY, type ColorTokens } from '../../theme/tokens.js'

/** Label size (pt): between the body's `md` and the title's `lg`, as every button already was. */
const BUTTON_FONT_SIZE = 15

export type ButtonKind = 'primary' | 'secondary' | 'danger' | 'neutral'
export type ButtonSize = 'md' | 'lg' | 'xl'

export interface ButtonProps {
  readonly label: string
  readonly onPress: () => void
  readonly kind?: ButtonKind
  readonly size?: ButtonSize
  readonly disabled?: boolean
  /** In flight: a spinner beside the label, and no second press. */
  readonly busy?: boolean
  /** Share a row equally with its siblings. */
  readonly grow?: boolean
  /** A glyph before the label, drawn in the label's own ink. */
  readonly icon?: (ink: string) => React.ReactNode
  /** A tone's fill and ink instead of the kind's own (a device's power button). Not used while disabled. */
  readonly paint?: { readonly fill: string; readonly ink: string }
  readonly testID?: string
}

export interface ButtonPaint {
  readonly fill: string | undefined
  readonly ink: string
  /** The 1px edge: the outline of a secondary button, and a resting (disabled) one so it keeps its edge on a hover-fill card. */
  readonly edge: string | undefined
}

/**
 * A resting (disabled) button drops its fill for the quiet surface and its ink for the disabled foreground, so it
 * reads the same in both themes instead of a washed-out or muddied accent; the quiet fill equals a `surfaceHover`
 * card, so the resting button also carries a subtle edge.
 */
export function buttonPaint(colors: ColorTokens, kind: ButtonKind, disabled: boolean): ButtonPaint {
  if (disabled) {
    return {
      fill: kind === 'secondary' ? undefined : colors.surfaceHover,
      ink: colors.foregroundDisabled,
      edge: kind === 'secondary' ? colors.border : colors.borderSubtle,
    }
  }
  if (kind === 'primary') return { fill: colors.primaryFill, ink: colors.primaryOn, edge: undefined }
  if (kind === 'danger') return { fill: colors.dangerFill, ink: colors.dangerOn, edge: undefined }
  if (kind === 'neutral') return { fill: colors.surfaceHover, ink: colors.foreground, edge: undefined }
  return { fill: undefined, ink: colors.foreground, edge: colors.border }
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  size = 'md',
  disabled = false,
  busy = false,
  grow = false,
  icon,
  paint,
  testID,
}: ButtonProps): React.JSX.Element {
  const { colors } = useTheme()
  const { fill, ink, edge } = paint !== undefined && !disabled ? { ...paint, edge: undefined } : buttonPaint(colors, kind, disabled)
  const inert = disabled || busy
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inert, busy }}
      disabled={inert}
      onPress={onPress}
      style={[
        styles.button,
        styles[size],
        fill !== undefined ? { backgroundColor: fill } : null,
        edge !== undefined ? { borderWidth: 1, borderColor: edge } : null,
        grow ? styles.grow : null,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={ink} /> : icon?.(ink)}
      <Text style={[styles.label, size === 'xl' ? styles.oneLine : null, { color: ink }]} numberOfLines={size === 'xl' ? 1 : undefined}>
        {label}
      </Text>
    </Pressable>
  )
}

export interface ConfirmFooterProps {
  readonly cancelLabel: string
  readonly onCancel: () => void
  readonly cancelDisabled?: boolean
  /** Absent ⇒ only the cancel button (a read-only view's Back). */
  readonly confirmLabel?: string
  readonly onConfirm?: () => void
  readonly confirmDisabled?: boolean
  readonly busy?: boolean
  readonly confirmKind?: Exclude<ButtonKind, 'secondary'>
  readonly testID?: string
}

export function ConfirmFooter({
  cancelLabel,
  onCancel,
  cancelDisabled = false,
  confirmLabel,
  onConfirm,
  confirmDisabled = false,
  busy = false,
  confirmKind = 'primary',
  testID,
}: ConfirmFooterProps): React.JSX.Element {
  return (
    <View style={styles.footer} testID={testID}>
      <Button label={cancelLabel} onPress={onCancel} kind="secondary" size="lg" grow disabled={cancelDisabled} />
      {confirmLabel !== undefined && onConfirm !== undefined ? (
        <Button
          label={confirmLabel}
          onPress={onConfirm}
          kind={confirmKind}
          size="lg"
          grow
          disabled={confirmDisabled}
          busy={busy}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm },
  md: { paddingVertical: SPACING.md, paddingHorizontal: SPACING.lg, borderRadius: RADIUS.md },
  lg: { paddingVertical: SPACING.lg, paddingHorizontal: SPACING.xl, borderRadius: RADIUS.lg },
  xl: { minHeight: 48, paddingVertical: SPACING.lg, paddingHorizontal: SPACING.lg, borderRadius: RADIUS.xl, gap: SPACING.md },
  grow: { flex: 1 },
  oneLine: { flexShrink: 1 },
  label: { fontSize: BUTTON_FONT_SIZE, fontWeight: TYPOGRAPHY.weight.medium },
  footer: { flexDirection: 'row', gap: SPACING.md },
})
