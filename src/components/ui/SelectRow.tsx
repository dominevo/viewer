import React from 'react'
import { Pressable, Text, View } from 'react-native'
import { ChevronsUpDown, type LucideIcon } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING } from '../../theme/tokens.js'
import { RowsMenu } from './RowsMenu.js'
import { useMenuAnchor } from './use-menu-anchor.js'

export interface SelectOption<T extends string | number> {
  readonly value: T
  readonly label: string
  readonly detail?: string
  /** Listed but not to be picked: dimmed and inert, `detail` says why. */
  readonly disabled?: boolean
}

/** The least width of a select's card: a short list is not a sliver under a wide control. */
export const SELECT_MENU_MIN_WIDTH = 200

interface SelectRowProps<T extends string | number> {
  /** Primary label on the left. */
  readonly label: string
  /** Optional leading lucide icon component. */
  readonly icon?: LucideIcon
  /** Discrete options listed in the menu. */
  readonly options: readonly SelectOption<T>[]
  /** Currently selected value. */
  readonly value: T
  /** Called with the chosen value when an option is tapped. */
  readonly onChange: (value: T) => void
  /** Hide the bottom hairline (e.g. for the last row in a card). */
  readonly last?: boolean
  /** A short line under the label, as on `Row`. */
  readonly description?: string
  /** A muted line under the row, inside it, as on `Row`. */
  readonly footnote?: string
}

/** A settings row that opens the list of its answers (`RowsMenu`: a sheet on a phone, a card on THIS row elsewhere). A tap
 *  used to cycle to the next value: that is a wizard, not a selector. */
export function SelectRow<T extends string | number>({
  label,
  icon: Icon,
  options,
  value,
  onChange,
  last = false,
  footnote,
  description,
}: SelectRowProps<T>) {
  const { colors } = useTheme()
  const { ref, anchor, visible, show, onClose } = useMenuAnchor()
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  )
  const active = options[index]
  const bottomLine = { borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.borderSubtle } as const

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: visible }}
        onPress={show}
        android_ripple={{ color: colors.surfaceHover }}
        style={({ pressed }) => ({ backgroundColor: pressed ? colors.surfaceHover : 'transparent' })}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: SPACING.lg,
            paddingHorizontal: SPACING.xl,
            paddingVertical: SPACING.lg,
            ...(footnote ? {} : bottomLine),
          }}
        >
          {Icon ? <Icon size={18} color={colors.foregroundMuted} /> : null}
          <View style={{ flex: 1, flexShrink: 1, minWidth: 0, gap: 2 }}>
            <Text style={{ color: colors.foreground, fontSize: 15, fontWeight: '500' }} numberOfLines={1}>
              {label}
            </Text>
            {description ? <Text style={{ color: colors.foregroundSubtle, fontSize: 12, lineHeight: 16 }}>{description}</Text> : null}
          </View>
          <View ref={ref} collapsable={false} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.xs }}>
            <Text style={{ color: colors.primary, fontSize: 14, fontWeight: '600', maxWidth: 160 }} numberOfLines={1}>
              {active?.label ?? ''}
            </Text>
            <ChevronsUpDown size={16} color={colors.foregroundSubtle} />
          </View>
        </View>
        {footnote ? (
          <View style={bottomLine}>
            <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 16, paddingHorizontal: SPACING.xl, paddingBottom: SPACING.lg }}>
              {footnote}
            </Text>
          </View>
        ) : null}
      </Pressable>

      <RowsMenu
        visible={visible}
        onClose={onClose}
        label={label}
        anchor={anchor}
        minWidth={Math.max(SELECT_MENU_MIN_WIDTH, anchor?.width ?? 0)}
        rows={options.map((option) => ({
          id: String(option.value),
          label: option.label,
          description: option.detail,
          disabled: option.disabled,
          selected: option.value === value,
          onPress: () => onChange(option.value),
        }))}
      />
    </>
  )
}
