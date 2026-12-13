/**
 * ActivityHalo — how the Activity centre shows its state on whatever carries it: the
 * progress ring, the running-count badge (9+), the "ready" dot on the corner and the
 * start pulse. Drawn once, here, for every carrier:
 *
 *   - `ActivityHalo` is the Activity button's own circle (idle: a hairline ring, a
 *     glyph inside as `children`).
 *   - `ActivityHaloOverlay` is the same signals laid around a neighbour that already
 *     has a face — the shell avatar. Idle it draws
 *     nothing, so the avatar stays the avatar until the Activity centre has something to say.
 */
import React, { memo, useEffect } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

import { useReducedMotion } from '../theme/motion.js'
import { useTheme } from '../theme/theme-provider.js'
import { TABULAR } from '../theme/tokens.js'
import { ActivityRing } from './ActivityRing.js'
import { START_PULSE_MS } from './activity-start-pulse.js'
import type { ActivitySignals } from './use-activity-signals.js'

/** Present only while the start-of-operation pulse plays. */
export const ACTIVITY_START_PULSE_TEST_ID = 'activity-start-pulse'

const BADGE = 16
const DOT = 9
/** How far the overlay's ring stands off the face it surrounds. */
const OVERLAY_GAP = 3
const OVERLAY_RING_WIDTH = 2

export interface ActivityHaloProps {
  /** Outer diameter of the ring. */
  readonly size: number
  readonly ringWidth: number
  readonly signals: ActivitySignals
  /** Draw the hairline ring while idle (the button) or only while something runs (an overlay). */
  readonly idleRing: boolean
  /** Draw the progress ring while work runs (default). A square carrier keeps only the count and the dot. */
  readonly ring?: boolean
  readonly children?: React.ReactNode
}

export const ActivityHalo = memo(function ActivityHalo({
  size,
  ringWidth,
  signals,
  idleRing,
  ring = true,
  children,
}: ActivityHaloProps): React.JSX.Element {
  const { colors } = useTheme()
  const { progress, running, unseen, pulsing } = signals
  const reduced = useReducedMotion()
  const beat = useSharedValue(0)
  // A new running activity is the acknowledgement of a download: the carrier
  // bounces and a ring spreads from it.
  useEffect(() => {
    if (!pulsing || reduced) return
    cancelAnimation(beat)
    beat.set(0)
    beat.set(withTiming(1, { duration: START_PULSE_MS, easing: Easing.out(Easing.quad) }))
  }, [pulsing, reduced, beat])
  const bounce = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + 0.22 * Math.sin(Math.PI * Math.min(beat.get() * 2, 1)) }],
  }))
  const ripple = useAnimatedStyle(() => ({
    opacity: 0.6 * (1 - beat.get()),
    transform: [{ scale: 1 + 0.9 * beat.get() }],
  }))
  const box = { width: size, height: size, borderRadius: size / 2 }

  return (
    <View style={styles.centre} pointerEvents="none">
      {pulsing ? (
        <Animated.View
          testID={ACTIVITY_START_PULSE_TEST_ID}
          pointerEvents="none"
          style={[styles.ripple, box, { borderColor: colors.primary }, ripple]}
        />
      ) : null}
      <Animated.View
        style={[
          styles.circle,
          box,
          { backgroundColor: idleRing && running > 0 ? colors.surfaceHover : 'transparent' },
          bounce,
        ]}
      >
        {ring && (idleRing || running > 0) ? (
          <ActivityRing
            size={size}
            strokeWidth={ringWidth}
            progress={progress}
            color={colors.primary}
            trackColor={running > 0 ? colors.border : colors.borderSubtle}
          />
        ) : null}
        {children}
        {running > 0 ? (
          <View style={[styles.badge, { backgroundColor: colors.primary }]}>
            <Text style={[styles.badgeText, TABULAR, { color: colors.primaryForeground }]}>
              {running > 9 ? '9+' : running}
            </Text>
          </View>
        ) : unseen > 0 ? (
          <View style={[styles.dot, { backgroundColor: colors.success, borderColor: colors.backgroundElevated }]} />
        ) : null}
      </Animated.View>
    </View>
  )
})

export interface ActivityHaloOverlayProps {
  /** Diameter of the face the halo surrounds. */
  readonly size: number
  readonly signals: ActivitySignals
  /** Draw the progress ring (default). A square carrier passes `false`: count and ready dot only. */
  readonly ring?: boolean
}

/** Lay the Activity signals (from `useActivitySignals`) around the parent (a positioned, `size`-wide circle). Touch passes through. */
export const ActivityHaloOverlay = memo(function ActivityHaloOverlay({ size, signals, ring = true }: ActivityHaloOverlayProps): React.JSX.Element {
  return (
    <View pointerEvents="none" style={[styles.overlay, { top: -OVERLAY_GAP, left: -OVERLAY_GAP }]}>
      <ActivityHalo size={size + 2 * OVERLAY_GAP} ringWidth={OVERLAY_RING_WIDTH} signals={signals} idleRing={false} ring={ring} />
    </View>
  )
})

const styles = StyleSheet.create({
  centre: { alignItems: 'center', justifyContent: 'center' },
  overlay: { position: 'absolute' },
  ripple: { position: 'absolute', borderWidth: 2 },
  circle: { alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 10, fontWeight: '700' },
  dot: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    borderWidth: 1.5,
  },
})
