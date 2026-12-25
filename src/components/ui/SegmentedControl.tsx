import React, { useState } from 'react'
import { Pressable, Text, View, type LayoutChangeEvent } from 'react-native'
import { hapticTap } from '../../lib/haptics.js'
import { useTheme } from '../../theme/theme-provider.js'
import { accentInk, SPACING, RADIUS, TYPOGRAPHY } from '../../theme/tokens.js'
import { GlassSurface } from './GlassSurface.js'
import { SlidingGlassPill } from './SlidingGlassPill.js'
import { segmentPillTarget } from './segment-pill.js'

export interface SegmentOption<T extends string> {
  readonly value: T
  readonly label: string
}

interface SegmentedControlProps<T extends string> {
  readonly options: readonly SegmentOption<T>[]
  /** `null` = the choice is not known: no segment is marked. */
  readonly value: T | null
  readonly onChange: (value: T) => void
  /**
   * `solid` (default): the track on the page background, for a control inside
   * a card. `glass`: the track is the tab bar's glass (`GlassSurface` `bar`) — the
   * tab-level section selector (`ScopeBar`), operator 2026-10-22. The chosen
   * segment is marked by the tab bar's sliding glass pill (`SlidingGlassPill`),
   * with `RADIUS.md` corners — more rectangular than the tab bar's capsule.
   */
  readonly variant?: 'solid' | 'glass'
  /**
   * `md` (default): the settings screens' segments. `sm`: the type scale of
   * the Library's filter row (`TYPOGRAPHY.size.sm`, the chips' size) — for a
   * control inside an anchored menu (`DisplayMenu`).
   */
  readonly size?: 'md' | 'sm'
  /** The chosen segment's own fill and ink on a quiet track (`surfaceHover`, no edge): a device page's choices. */
  readonly paint?: { readonly fill: string; readonly ink: string }
  readonly disabled?: boolean
  /** What the segments choose, for a screen reader. */
  readonly label?: string
  readonly testID?: string
}

/** A simple equal-width segmented control. The active segment is filled with the
 *  primary color; the track sits on the elevated background so it reads as a
 *  control inside a `surface` card. Generic over the option value type. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  variant = 'solid',
  size = 'md',
  paint,
  disabled = false,
  label,
  testID,
}: SegmentedControlProps<T>) {
  const { colors, mode } = useTheme()
  const glass = variant === 'glass'
  const [trackWidth, setTrackWidth] = useState(0)
  const onLayout = (e: LayoutChangeEvent): void => setTrackWidth(e.nativeEvent.layout.width)
  const pill = segmentPillTarget(
    options.findIndex((o) => o.value === value),
    options.length,
    trackWidth,
    SPACING.xs,
    SPACING.xs,
  )
  return (
    <View
      onLayout={glass ? onLayout : undefined}
      testID={testID ?? (glass ? 'segmented-control-glass' : undefined)}
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        borderRadius: RADIUS.lg,
        padding: SPACING.xs,
        gap: SPACING.xs,
        ...(glass
          ? { overflow: 'hidden' }
          : paint !== undefined
          ? { backgroundColor: colors.surfaceHover, borderRadius: RADIUS.xl, opacity: disabled ? 0.5 : 1 }
          : { backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1 }),
      }}
    >
      {glass ? <GlassSurface fill radius={RADIUS.lg} variant="bar" shadow={false} dense pointerEvents="none" /> : null}
      {glass && trackWidth > 0 ? (
        <SlidingGlassPill
          target={pill}
          radius={RADIUS.md}
          style={{ top: SPACING.xs, bottom: SPACING.xs }}
          testID="segmented-control-pill"
        />
      ) : null}
      {options.map((option) => {
        const active = option.value === value
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active, disabled }}
            disabled={disabled}
            // Re-picking the ALREADY active segment still answers the touch:
            // the press happened, and silence would read as a missed tap.
            onPress={() => { hapticTap(); onChange(option.value) }}
            style={{
              flex: 1,
              // A segment may shrink below its label's width: the label then
              // ellipsizes inside it instead of pushing the track past its card.
              minWidth: 0,
              alignItems: 'center',
              paddingVertical: size === 'sm' ? SPACING.sm : SPACING.md,
              paddingHorizontal: SPACING.xs,
              borderRadius: RADIUS.md,
              backgroundColor: active && paint !== undefined ? paint.fill : active && !glass ? colors.primary : 'transparent',
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                color: active ? (glass ? accentInk(mode) : (paint?.ink ?? colors.primaryForeground)) : paint === undefined ? colors.foregroundMuted : colors.foreground,
                fontSize: size === 'sm' ? TYPOGRAPHY.size.sm : TYPOGRAPHY.size.md,
                fontWeight: active ? TYPOGRAPHY.weight.bold : TYPOGRAPHY.weight.regular,
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}
