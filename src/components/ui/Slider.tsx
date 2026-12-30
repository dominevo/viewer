/**
 * Slider — a value on a track, moved by finger, pointer or keyboard.
 *
 * While it moves, `onPreview` says where the finger is; the value is sent once, by `onCommit`, when it is let go. An
 * unknown value (`null`) draws an empty track with no thumb, never the minimum.
 *
 * The gesture is `use-value-drag`: a movement sideways takes the finger, one up or down is scrolling for as long as it stays
 * down. So a scroll that starts here, and a tap, send nothing: what a slider moves can be a motor.
 */
import React from 'react'
import { StyleSheet, View } from 'react-native'

import { useTheme } from '../../theme/theme-provider.js'
import { CONTROL, RADIUS } from '../../theme/tokens.js'
import { useValueDrag } from './use-value-drag.js'

const TRACK = 6
const THUMB = 20

export interface SliderProps {
  readonly label: string
  /** The value in words, as it is drawn beside the label. */
  readonly valueText: string
  readonly value: number | null
  readonly min: number
  readonly max: number
  readonly step: number
  readonly onPreview?: (value: number | null) => void
  readonly onCommit: (value: number) => void
  readonly disabled?: boolean
  /** The colour of the part before the thumb; the accent when absent. */
  readonly fill?: string
  readonly testID?: string
}

export function Slider({ label, valueText, value, min, max, step, onPreview, onCommit, disabled = false, fill, testID }: SliderProps): React.JSX.Element {
  const { colors } = useTheme()
  const { bind, fraction: at, length: width } = useValueDrag({ label, valueText, value, min, max, step, onPreview, onCommit, disabled, start: 'finger', inset: THUMB / 2 })
  return (
    <View {...bind([styles.touch, disabled ? styles.disabled : null])} testID={testID}>
      <View style={[styles.track, styles.inert, { backgroundColor: colors.surfaceHover }]}>
        {at === null ? null : <View style={[styles.fill, { width: `${at * 100}%`, backgroundColor: fill ?? colors.primaryFill }]} />}
      </View>
      {at === null || width === 0 ? null : (
        <View
          testID={testID === undefined ? undefined : `${testID}-thumb`}
          style={[styles.thumb, styles.inert, { left: at * (width - THUMB), backgroundColor: colors.onPicture, borderColor: colors.border, shadowColor: colors.mediaBlack }]}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  touch: { height: CONTROL.lg, justifyContent: 'center' },
  disabled: { opacity: 0.5 },
  inert: { pointerEvents: 'none' },
  track: { height: TRACK, borderRadius: RADIUS.pill, marginHorizontal: THUMB / 2, overflow: 'hidden' },
  fill: { height: TRACK, borderRadius: RADIUS.pill },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    borderRadius: RADIUS.pill,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.25,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
})
