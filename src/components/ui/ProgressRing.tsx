/**
 * ProgressRing — a circular progress with optional content in the middle.
 *
 * `value` is `0..1`, or `null` for UNKNOWN: unknown is a short arc that turns and announces no number, exactly as
 * `ProgressStrip` treats it (`lib/progress.ts`), never an empty ring. 0 is a known, empty ring that says 0.
 * The turn is a UI-thread rotation, mounted only while the value is unknown, and it does not run under Reduce Motion (a static arc).
 */
import React, { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import Svg, { Circle } from 'react-native-svg'

import { useReducedMotion } from '../../theme/motion.js'
import { useTheme } from '../../theme/theme-provider.js'
import { ringAccessibilityValue, ringArcLength, ringGeometry, ringProgress } from './progress-ring-model.js'

/** The drawn arc of a KNOWN ring (also present at 0, where it has no length). */
export const PROGRESS_RING_ARC_TEST_ID = 'progress-ring-arc'
/** The turning arc of an UNKNOWN ring. */
export const PROGRESS_RING_SWEEP_TEST_ID = 'progress-ring-sweep'

const DEFAULT_SIZE = 64
const DEFAULT_STROKE = 6
/** The length of the turning arc, as a fraction of the circle. */
const SWEEP_FRACTION = 0.28
const TURN_MS = 1200

export interface ProgressRingProps {
  /** `0..1`, or `null` when how far is not known. */
  readonly value: number | null
  /** The ring's outer size in px. Default 64. */
  readonly size?: number
  /** The stroke width in px. Default 6. */
  readonly strokeWidth?: number
  /** Drawn in the middle (a percentage, an icon). */
  readonly children?: React.ReactNode
  /** What is progressing; read out with the value. */
  readonly label?: string
  readonly testID?: string
}

export function ProgressRing({ value, size = DEFAULT_SIZE, strokeWidth = DEFAULT_STROKE, children, label, testID }: ProgressRingProps): React.JSX.Element {
  const { colors } = useTheme()
  const progress = ringProgress(value)
  const { radius, circumference, center } = ringGeometry(size, strokeWidth)
  const announced = ringAccessibilityValue(progress)
  const arc = progress.kind === 'known' ? ringArcLength(progress, circumference) : circumference * SWEEP_FRACTION
  const circle = (stroke: string, length: number | null): React.JSX.Element => (
    <Circle
      cx={center}
      cy={center}
      r={radius}
      stroke={stroke}
      strokeWidth={strokeWidth}
      fill="none"
      strokeLinecap="round"
      {...(length === null ? {} : { strokeDasharray: `${length} ${circumference}`, transform: `rotate(-90 ${center} ${center})` })}
    />
  )
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={announced}
      aria-valuemin={announced.min}
      aria-valuemax={announced.max}
      {...(announced.now === undefined ? {} : { 'aria-valuenow': announced.now })}
      {...(label === undefined ? {} : { accessibilityLabel: label })}
      style={{ width: size, height: size }}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={StyleSheet.absoluteFill}>
        {circle(colors.surfaceHover, null)}
      </Svg>
      {progress.kind === 'known' ? (
        <View testID={PROGRESS_RING_ARC_TEST_ID} style={StyleSheet.absoluteFill}>
          <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            {arc > 0 ? circle(colors.primary, arc) : null}
          </Svg>
        </View>
      ) : (
        <TurningArc size={size}>
          <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            {circle(colors.primary, arc)}
          </Svg>
        </TurningArc>
      )}
      {children === undefined ? null : <View style={styles.centre}>{children}</View>}
    </View>
  )
}

function TurningArc({ size, children }: { readonly size: number; readonly children: React.ReactNode }): React.JSX.Element {
  const turn = useSharedValue<number>(0)
  // Reduce Motion: the unknown arc stays where it is (static, still no number announced).
  const reduced = useReducedMotion()
  useEffect(() => {
    turn.set(0)
    if (reduced) return
    turn.set(withRepeat(withTiming(1, { duration: TURN_MS, easing: Easing.linear }), -1, false))
    return () => cancelAnimation(turn)
  }, [turn, reduced])
  const turnStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get() * 360}deg` }] }))
  return (
    <Animated.View testID={PROGRESS_RING_SWEEP_TEST_ID} pointerEvents="none" style={[{ width: size, height: size }, StyleSheet.absoluteFill, turnStyle]}>
      {children}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  centre: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
})
