/**
 * TileGlyph — the round symbol of a device tile (variant A) and the building block of every other
 * variant: tone fill, outline or dashed ring, an optional badge at the bottom right, and an icon that
 * turns while the device runs. The icon is a catalog key.
 */
import React, { memo, useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated'
import { Lock, TriangleAlert } from '../../lib/icons.js'
import { useReducedMotion } from '../../theme/motion.js'
import { useTheme } from '../../theme/theme-provider.js'
import { CatalogIcon } from '../CatalogIcon.js'
import {
  GLYPH_BADGE_FRACTION, GLYPH_BADGE_ICON_FRACTION, GLYPH_BADGE_OFFSET_FRACTION, GLYPH_BADGE_RING, GLYPH_BADGE_STROKE,
  GLYPH_ICON_FRACTION, GLYPH_STROKE_RING, GLYPH_STROKE_SOLID, resolveGlyphPaint,
} from './tile-model.js'
import type { TileVisual } from './tile-types.js'

/** One turn of a spinning icon. */
const SPIN_MS = 2400

export interface TileGlyphProps {
  readonly visual: TileVisual
  /** The glyph's diameter. */
  readonly size?: number
  readonly testID?: string
}

export const TileGlyph = memo(function TileGlyph({ visual, size = 28, testID }: TileGlyphProps): React.JSX.Element {
  const { colors } = useTheme()
  const reduced = useReducedMotion()
  const paint = resolveGlyphPaint(colors, visual.tone, visual.fill)
  const turn = useSharedValue<number>(0)
  const spin = visual.spinning === true && !reduced

  useEffect(() => {
    if (!spin) {
      cancelAnimation(turn)
      turn.set(0)
      return
    }
    turn.set(withRepeat(withTiming(360, { duration: SPIN_MS, easing: Easing.linear }), -1))
    return () => cancelAnimation(turn)
  }, [spin, turn])

  const turning = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }))
  const iconSize = Math.round(size * GLYPH_ICON_FRACTION)
  const badgeSize = Math.round(size * GLYPH_BADGE_FRACTION)
  const BadgeIcon = visual.badge === 'alert' ? TriangleAlert : Lock

  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.glyph,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: paint.background,
          borderWidth: paint.borderWidth,
          borderColor: paint.borderColor,
          borderStyle: paint.borderStyle,
        },
      ]}
    >
      <Animated.View style={turning}>
        <CatalogIcon iconKey={visual.icon} size={iconSize} color={paint.iconColor} strokeWidth={visual.fill === 'solid' ? GLYPH_STROKE_SOLID : GLYPH_STROKE_RING} />
      </Animated.View>
      {visual.badge !== undefined ? (
        <View
          style={[
            styles.badge,
            {
              width: badgeSize,
              height: badgeSize,
              borderRadius: badgeSize / 2,
              right: size * GLYPH_BADGE_OFFSET_FRACTION,
              bottom: size * GLYPH_BADGE_OFFSET_FRACTION,
              backgroundColor: colors.foreground,
              borderColor: colors.background,
            },
          ]}
        >
          <BadgeIcon size={Math.round(badgeSize * GLYPH_BADGE_ICON_FRACTION)} color={colors.background} strokeWidth={GLYPH_BADGE_STROKE} />
        </View>
      ) : null}
    </View>
  )
})

const styles = StyleSheet.create({
  glyph: { alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', alignItems: 'center', justifyContent: 'center', borderWidth: GLYPH_BADGE_RING },
})
