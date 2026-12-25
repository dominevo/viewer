/**
 * Slider — a value on a track, moved by finger, pointer or keyboard.
 *
 * While it moves, `onPreview` says where the finger is; the value is sent once, by `onCommit`, when it is let go. An
 * unknown value (`null`) draws an empty track with no thumb, never the minimum.
 *
 * A finger put down on it has not chosen yet. Only when it goes sideways does the slider take the gesture and hold the
 * control lock, so the sheet and the scroll around it stand still; one that goes up or down is scrolling, for as long as it
 * stays down. So a scroll that starts here, and a tap, send nothing: what a slider moves can be a motor.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Platform, StyleSheet, View, type AccessibilityActionEvent, type LayoutChangeEvent, type ViewProps, type ViewStyle } from 'react-native'

import { useTheme } from '../../theme/theme-provider.js'
import { CONTROL, RADIUS } from '../../theme/tokens.js'
import { beginControlDrag, endControlDrag } from './control-drag-lock.js'
import { fractionOf, gestureOf, snapValue, valueAt } from './slider-model.js'

type KeyDownEvent = Parameters<NonNullable<ViewProps['onKeyDown']>>[0]

type ResponderName =
  | 'onStartShouldSetResponder'
  | 'onMoveShouldSetResponder'
  | 'onResponderTerminationRequest'
  | 'onResponderGrant'
  | 'onResponderMove'
  | 'onResponderRelease'
  | 'onResponderTerminate'

interface FingerDown {
  /** Where on the track the finger went down (0..1), and where on the page that was. */
  readonly start: number
  readonly pageX: number
  readonly pageY: number
}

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
  const [width, setWidth] = useState(0)
  const [dragged, setDragged] = useState<number | null>(null)
  /** `null` = no finger, or one that is scrolling. */
  const down = useRef<FingerDown | null>(null)
  const range = useMemo(() => ({ min, max, step }), [min, max, step])
  const locked = useRef(false)
  const release = (): void => {
    if (!locked.current) return
    locked.current = false
    endControlDrag()
  }
  useEffect(() => release, [])

  const travel = width - THUMB
  const show = (next: number | null): void => {
    setDragged(next)
    onPreview?.(next)
  }
  /** Where the finger is on the page, from where it went down: a move that is skipped is made up by the next. */
  const under = (from: FingerDown, pageX: number): number => valueAt(from.start + (pageX - from.pageX) / travel, range)
  const live = (): boolean => !disabled && travel > 0
  const end = (): void => {
    down.current = null
    release()
    show(null)
  }
  const touch: Pick<ViewProps, ResponderName> = {
    onStartShouldSetResponder: ({ nativeEvent }) => {
      // A second finger is not a slide.
      const alone = nativeEvent.touches.length <= 1
      down.current = live() && alone ? { start: (nativeEvent.locationX - THUMB / 2) / travel, pageX: nativeEvent.pageX, pageY: nativeEvent.pageY } : null
      return false
    },
    onMoveShouldSetResponder: ({ nativeEvent }) => {
      const from = down.current
      if (from === null || !live()) return false
      const gesture = gestureOf(nativeEvent.pageX - from.pageX, nativeEvent.pageY - from.pageY)
      if (gesture === 'scroll') down.current = null
      return gesture === 'slide'
    },
    onResponderTerminationRequest: () => false,
    onResponderGrant: ({ nativeEvent }) => {
      if (down.current === null) return
      locked.current = true
      beginControlDrag()
      show(under(down.current, nativeEvent.pageX))
    },
    onResponderMove: ({ nativeEvent }) => {
      if (down.current !== null) show(under(down.current, nativeEvent.pageX))
    },
    onResponderRelease: ({ nativeEvent }) => {
      const from = down.current
      end()
      if (from !== null && live()) onCommit(under(from, nativeEvent.pageX))
    },
    // Taken away before it was let go: nothing was chosen.
    onResponderTerminate: end,
  }

  const shown = dragged ?? value
  const at = shown === null ? null : fractionOf(shown, range)
  const nudge = (direction: -1 | 1): void => {
    // One step from an unknown value is not a value.
    if (disabled || value === null) return
    const next = snapValue(value + direction * step, range)
    if (next !== value) onCommit(next)
  }
  const onKeyDown = (event: KeyDownEvent): void => {
    const { key } = event.nativeEvent
    const direction = key === 'ArrowRight' || key === 'ArrowUp' ? 1 : key === 'ArrowLeft' || key === 'ArrowDown' ? -1 : null
    if (direction === null) return
    event.preventDefault()
    nudge(direction)
  }
  return (
    <View
      {...touch}
      onKeyDown={onKeyDown}
      testID={testID}
      accessible
      tabIndex={disabled ? -1 : 0}
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={shown ?? undefined}
      aria-valuetext={valueText}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event: AccessibilityActionEvent) => nudge(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      style={[styles.touch, WEB_TOUCH, disabled ? styles.disabled : null]}
    >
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

/** In a browser the page keeps the vertical scroll, and a drag selects no words. */
const WEB_TOUCH: ViewStyle & { readonly touchAction?: 'pan-y'; readonly userSelect?: 'none' } = Platform.OS === 'web' ? { touchAction: 'pan-y', userSelect: 'none' } : {}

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
