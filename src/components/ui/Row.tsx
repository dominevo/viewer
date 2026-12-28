import React from 'react'
import { Pressable, Text, View } from 'react-native'
import { Check, ChevronRight, type LucideIcon } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { accentInk, CONTROL, ICON, RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'

export interface RowProps {
  /** Primary label on the left. */
  readonly label: string
  /** Optional secondary description below the label (subtle), as on `ToggleRow`. */
  readonly description?: string
  /** Optional secondary value shown on the right (muted), before the check of an option. Ignored when `right` is set. */
  readonly value?: string
  /** Optional leading lucide icon component. */
  readonly icon?: LucideIcon
  /** When set, the row is pressable and renders a trailing chevron. */
  readonly onPress?: () => void
  /** Render the label (and icon) in the danger color. */
  readonly danger?: boolean
  /** Custom trailing content; takes precedence over `value`/chevron. */
  readonly right?: React.ReactNode
  /** Hide the bottom hairline (e.g. for the last row in a card). */
  readonly last?: boolean
  /** Custom leading content (a status dot); replaces `icon`. */
  readonly leading?: React.ReactNode
  /** The row is the one open beside a list (master-detail): drawn on the hover surface. */
  readonly selected?: boolean
  /** Not available: label and icon muted, never pressable, announced as disabled. The description stays (it says why). */
  readonly disabled?: boolean
  /** The row runs an action (remove, delete), it does not open anything: pressable, but no trailing chevron. */
  readonly action?: boolean
  /** A muted line under the row's content, inside the row (aligned with the label, no separator above it). */
  readonly footnote?: string
  /** What is wrong with this row's value, in the danger colour right under it. Takes the footnote's place. */
  readonly error?: string
  /**
   * The row is one option of a single choice: announced as a radio (checked or not) and trailed by a check when it is
   * the chosen one, never by a chevron. The rows of one choice sit in a `radiogroup`.
   */
  readonly checked?: boolean
  /**
   * With `checked`: the row is one of SEVERAL that may be chosen together, so it is announced as a checkbox, not a
   * radio. The look is the same.
   */
  readonly multiple?: boolean
  /** With `checked`: a short mark before the check (the option's place among the chosen ones). */
  readonly badge?: string
  /** The label wraps instead of ending in an ellipsis: for a row whose label must stay whole at a large text size. */
  readonly wrap?: boolean
  /** At least a full touch high, whatever its text. */
  readonly tall?: boolean
  readonly testID?: string
}

/** A single settings row inside a `Section` card: leading icon + label on the
 *  left, an optional muted value / custom right slot, and a chevron when the row
 *  is pressable. Themed; draws a bottom hairline unless `last`. */
export function Row({ label, description, value, icon: Icon, onPress, danger = false, right, last = false, leading, selected = false, disabled = false, action = false, footnote: hint, error, checked, multiple = false, badge, wrap = false, tall = false, testID }: RowProps) {
  const { colors, mode } = useTheme()
  const footnote = error ?? hint
  const labelColor = disabled ? colors.foregroundSubtle : danger ? colors.danger : colors.foreground
  const iconColor = disabled ? colors.foregroundSubtle : danger ? colors.danger : colors.foregroundMuted
  const pressable = typeof onPress === 'function' && !disabled
  const option = checked !== undefined
  const optionRole = multiple ? 'checkbox' : 'radio'
  const labelLines = wrap ? undefined : 1
  // A fixed slot, so the labels of the options that are not chosen wrap where the chosen one's does. The check is the
  // accent's ink: the light theme's amber is too pale for a mark on a light card.
  const check = <View style={{ width: ICON.lg, height: ICON.lg }}>{checked ? <Check size={ICON.lg} color={accentInk(mode)} /> : null}</View>
  const valueText = value ? (
    <Text style={{ color: colors.foregroundMuted, fontSize: 14, maxWidth: '55%' }} numberOfLines={1}>
      {value}
    </Text>
  ) : null
  const trailing = option ? (
    badge === undefined ? (
      <>
        {valueText}
        {check}
      </>
    ) : (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.lg }}>
        <View style={{ paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs, borderRadius: RADIUS.pill, backgroundColor: colors.surfaceHover }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.xs }}>{badge}</Text>
        </View>
        {check}
      </View>
    )
  ) : (
    right
  )

  const bottomLine = { borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.borderSubtle } as const
  const line = (
    <View
      testID={pressable || disabled || footnote || option ? undefined : testID}
      style={{
        backgroundColor: selected ? colors.surfaceHover : 'transparent',
        flexDirection: 'row',
        alignItems: 'center',
        gap: SPACING.lg,
        paddingHorizontal: SPACING.xl,
        paddingVertical: SPACING.lg,
        ...(tall ? { minHeight: CONTROL.lg } : {}),
        ...(footnote ? {} : bottomLine),
      }}
    >
      {leading ?? (Icon ? <Icon size={18} color={iconColor} /> : null)}
      {description ? (
        <View style={{ flex: 1, flexShrink: 1, minWidth: 0, gap: 2 }}>
          <Text style={{ color: labelColor, fontSize: 15, fontWeight: '500' }} numberOfLines={labelLines}>
            {label}
          </Text>
          <Text style={{ color: colors.foregroundSubtle, fontSize: 12, lineHeight: 16 }}>{description}</Text>
        </View>
      ) : (
        <Text style={{ flex: 1, color: labelColor, fontSize: 15, fontWeight: '500' }} numberOfLines={labelLines}>
          {label}
        </Text>
      )}
      {trailing ?? valueText}
      {pressable && !trailing && !action ? <ChevronRight size={18} color={colors.foregroundSubtle} /> : null}
    </View>
  )
  const content = footnote ? (
    <View testID={pressable || disabled || option ? undefined : testID} style={bottomLine}>
      {line}
      <Text
        testID={error !== undefined && testID !== undefined ? `${testID}-error` : undefined}
        style={{ color: error === undefined ? colors.foregroundMuted : colors.danger, fontSize: 12, lineHeight: 16, paddingHorizontal: SPACING.xl, paddingBottom: SPACING.lg }}
      >
        {footnote}
      </Text>
    </View>
  ) : (
    line
  )

  if (disabled) {
    return (
      <View
        testID={testID}
        accessible
        accessibilityRole={option ? optionRole : 'button'}
        accessibilityState={option ? { disabled: true, checked } : { disabled: true }}
        {...(option ? { 'aria-checked': checked } : {})}
        aria-disabled
      >
        {content}
      </View>
    )
  }
  if (!pressable) {
    if (!option) return content
    return (
      <View testID={testID} accessible accessibilityRole={optionRole} accessibilityState={{ checked }} aria-checked={checked}>
        {content}
      </View>
    )
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole={option ? optionRole : 'button'}
      accessibilityState={option ? { checked } : { selected }}
      {...(option ? { 'aria-checked': checked } : {})}
      onPress={onPress}
      android_ripple={{ color: colors.surfaceHover }}
      style={({ pressed }) => ({ backgroundColor: pressed ? colors.surfaceHover : 'transparent' })}
    >
      {content}
    </Pressable>
  )
}
