/**
 * FilterChip — one facet of a filter bar, drawn as a pill that states its own
 * selection and opens a menu on itself.
 *
 * Extracted from `EventsFilterBar` on 2026-09-13 so the Library's merged gallery
 * filters the SAME way rather than a vaguely similar way. It is the shape the
 * operator asked for by name: every selected point visible and split out, one
 * chip per question, the answer on the chip. A single "Filters" button hiding a
 * full-page sheet states only how MANY facets are narrowed, never which, and the two screens then
 * disagreed about what a filter even looks like.
 *
 * The chip owns the anchor View: an {@link AnchoredMenu} measures the control it
 * belongs to, and a caller holding its own wrapper would be free to measure
 * something other than the pill the operator pressed.
 */
import type { ViewInstance } from 'react-native'
import React, { memo, type ComponentType, type ReactNode, type RefObject } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../../theme/theme-provider.js'
import { accentInk, GLASS_BAR, ICON, RADIUS, SPACING, TYPOGRAPHY, withAlpha } from '../../theme/tokens.js'
import { ChevronDown } from '../../lib/icons.js'
import { chipAccessibilityState } from './filter-chip-model.js'
import { GLASS_ACCENT_ALPHA } from './GlassActionBar.js'
import { GlassSurface } from './GlassSurface.js'
import { GLASS_PRESS } from './glass-press.js'

/** The shape every lucide glyph in this app satisfies. */
export type FilterChipIcon = ComponentType<{ size: number; color: string }>

export interface FilterChipProps {
  /** The question this facet answers ("Cameras", "Types"). */
  readonly label: string
  /**
   * The ANSWER, shown after the label ("Cameras · 3", "Types · All").
   * Omitted for a chip that is an action rather than a facet (Reset).
   */
  readonly value?: string
  /**
   * The Library bar's form ("Cameras 3 ▾"): how many answers are picked,
   * written after the label only when there is one — an unnarrowed facet reads
   * as just its question. Takes the place of `value`.
   */
  readonly count?: number
  /** Draw the ▾ that says "this opens a menu". */
  readonly menu?: boolean
  /** True when this facet is actually narrowing something. */
  readonly active: boolean
  readonly onPress: () => void
  readonly icon?: FilterChipIcon
  /** Drawn before the label, after `icon` (a small face, a dot); the caller sizes it, 18 pt or less keeps the chip's height. */
  readonly leading?: ReactNode
  /** The wrapper an `AnchoredMenu` measures. Omit for a chip with no menu. */
  readonly anchorRef?: RefObject<ViewInstance | null>
  readonly accessibilityLabel?: string
  /**
   * Inert: rendered, dimmed, and unpressable.
   *
   * For a chip whose PLACE must not move — Reset sits first on every filter
   * bar so it is always in the same spot, and a chip that vanished when there
   * was nothing to clear would shift every other chip left exactly when the
   * operator went to press it.
   */
  readonly disabled?: boolean
  /**
   * The chip sits on the elevated layer (a sheet), where `surface` is the same colour as the ground in dark and the
   * chip would read as bare text: it takes the hover surface instead.
   */
  readonly raised?: boolean
  /**
   * `tab` for a chip that SWITCHES the list under it rather than narrowing a
   * facet (the Notification Center's rule-kind strip): announced as a tab,
   * with `active` as its selected state. Default `button`.
   */
  readonly role?: 'button' | 'tab'
  /**
   * `glass` for the chips of the Library bar, which share a row with a `GlassActionBar`: its height, its glass and edge,
   * and an active chip in the wash and ink of a lit segment. No drop shadow, as that bar has none: the row scrolls, and
   * the scroller would cut it. Default `flat`, the chip of every other screen.
   */
  readonly look?: 'flat' | 'glass'
}

export const FilterChip = memo(function FilterChip({
  label,
  value,
  active,
  onPress,
  icon: Icon,
  leading,
  anchorRef,
  accessibilityLabel,
  disabled = false,
  raised = false,
  count,
  menu = false,
  role = 'button',
  look = 'flat',
}: FilterChipProps) {
  const { colors, mode } = useTheme()
  const glass = look === 'glass'
  const background = active ? colors.primary : raised ? colors.surfaceHover : colors.surface
  const foreground = glass
    ? active
      ? accentInk(mode)
      : colors.foreground
    : active
      ? colors.primaryForeground
      : colors.foregroundMuted
  const text =
    count !== undefined
      ? count > 0
        ? `${label} ${String(count)}`
        : label
      : value === undefined
        ? label
        : `${label} · ${value}`

  const content = (
    <>
      {Icon !== undefined ? <Icon size={glass ? ICON.md : ICON.sm} color={foreground} /> : null}
      {leading}
      <Text style={[styles.chipText, glass ? styles.glassText : null, { color: foreground }]}>{text}</Text>
      {menu ? <ChevronDown size={glass ? ICON.sm : 12} color={foreground} /> : null}
    </>
  )
  const press = {
    onPress,
    disabled,
    accessibilityRole: role,
    accessibilityState: chipAccessibilityState(role, menu, disabled, active),
    accessibilityLabel: accessibilityLabel ?? text,
  } as const

  return (
    // `collapsable={false}` keeps the View in the native hierarchy: a collapsed
    // one has nothing to `measureInWindow`, and the menu opens at 0,0.
    <View ref={anchorRef} collapsable={false}>
      {glass ? (
        <GlassSurface
          interactive={!disabled}
          shadow={false}
          style={[styles.glass, disabled ? styles.disabled : null]}
        >
          <Pressable {...press} hitSlop={GLASS_BAR.slop} style={({ pressed }) => [styles.glassChip, pressed ? styles.pressed : null]}>
            {active ? <View testID="chip-wash" pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha(colors.primary, GLASS_ACCENT_ALPHA) }]} /> : null}
            {content}
          </Pressable>
        </GlassSurface>
      ) : (
        <Pressable
          {...press}
          style={[
            styles.chip,
            Icon !== undefined || leading !== undefined || menu ? styles.iconChip : null,
            { backgroundColor: background },
            disabled ? styles.disabled : null,
          ]}
        >
          {content}
        </Pressable>
      )}
    </View>
  )
})

const styles = StyleSheet.create({
  // SPACING.md vertical: a chip is as tall as the day cursor's 30 pt buttons beside it.
  chip: { paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md, borderRadius: RADIUS.pill },
  iconChip: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  // The height is stated on the outer box: left to the content, the native glass grows to what its parent offers.
  glass: { height: GLASS_BAR.height },
  // The wash is laid inside, as a lit segment's is: the system glass would take a tint its own way.
  glassChip: { height: GLASS_BAR.height, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingHorizontal: SPACING.lg },
  glassText: { fontSize: GLASS_BAR.caption.font },
  pressed: { opacity: GLASS_PRESS.pressed.opacity },
  disabled: { opacity: 0.4 },
  chipText: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
})
