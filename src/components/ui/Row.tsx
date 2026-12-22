import React from 'react'
import { Pressable, Text, View } from 'react-native'
import { ChevronRight, type LucideIcon } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING } from '../../theme/tokens.js'

export interface RowProps {
  /** Primary label on the left. */
  readonly label: string
  /** Optional secondary description below the label (subtle), as on `ToggleRow`. */
  readonly description?: string
  /** Optional secondary value shown on the right (muted). Ignored when `right` is set. */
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
  readonly testID?: string
}

/** A single settings row inside a `Section` card: leading icon + label on the
 *  left, an optional muted value / custom right slot, and a chevron when the row
 *  is pressable. Themed; draws a bottom hairline unless `last`. */
export function Row({ label, description, value, icon: Icon, onPress, danger = false, right, last = false, leading, selected = false, disabled = false, action = false, footnote, testID }: RowProps) {
  const { colors } = useTheme()
  const labelColor = disabled ? colors.foregroundSubtle : danger ? colors.danger : colors.foreground
  const iconColor = disabled ? colors.foregroundSubtle : danger ? colors.danger : colors.foregroundMuted
  const pressable = typeof onPress === 'function' && !disabled

  const bottomLine = { borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.borderSubtle } as const
  const line = (
    <View
      testID={pressable || disabled || footnote ? undefined : testID}
      style={{
        backgroundColor: selected ? colors.surfaceHover : 'transparent',
        flexDirection: 'row',
        alignItems: 'center',
        gap: SPACING.lg,
        paddingHorizontal: SPACING.xl,
        paddingVertical: SPACING.lg,
        ...(footnote ? {} : bottomLine),
      }}
    >
      {leading ?? (Icon ? <Icon size={18} color={iconColor} /> : null)}
      {description ? (
        <View style={{ flex: 1, flexShrink: 1, minWidth: 0, gap: 2 }}>
          <Text style={{ color: labelColor, fontSize: 15, fontWeight: '500' }} numberOfLines={1}>
            {label}
          </Text>
          <Text style={{ color: colors.foregroundSubtle, fontSize: 12, lineHeight: 16 }}>{description}</Text>
        </View>
      ) : (
        <Text style={{ flex: 1, color: labelColor, fontSize: 15, fontWeight: '500' }} numberOfLines={1}>
          {label}
        </Text>
      )}
      {right ??
        (value ? (
          <Text
            style={{ color: colors.foregroundMuted, fontSize: 14, maxWidth: '55%' }}
            numberOfLines={1}
          >
            {value}
          </Text>
        ) : null)}
      {pressable && !right && !action ? <ChevronRight size={18} color={colors.foregroundSubtle} /> : null}
    </View>
  )
  const content = footnote ? (
    <View testID={pressable || disabled ? undefined : testID} style={bottomLine}>
      {line}
      <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 16, paddingHorizontal: SPACING.xl, paddingBottom: SPACING.lg }}>{footnote}</Text>
    </View>
  ) : (
    line
  )

  if (disabled) {
    return (
      <View testID={testID} accessible accessibilityRole="button" accessibilityState={{ disabled: true }} aria-disabled>
        {content}
      </View>
    )
  }
  if (!pressable) return content

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      android_ripple={{ color: colors.surfaceHover }}
      style={({ pressed }) => ({ backgroundColor: pressed ? colors.surfaceHover : 'transparent' })}
    >
      {content}
    </Pressable>
  )
}
