/**
 * Slider — a value on a track, moved by finger, pointer or keyboard.
 *
 * While it moves, `onPreview` says where the finger is; the value is sent once, by `onCommit`, when it is let go. An
 * unknown value (`null`) draws an empty track with no thumb, never the minimum. The drag holds the control lock, so the
 * sheet and the scroll around it stand still.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View, type AccessibilityActionEvent, type LayoutChangeEvent, type ViewProps } from 'react-native'

import { useTheme } from '../../theme/theme-provider.js'
import { CONTROL, RADIUS } from '../../theme/tokens.js'
import { beginControlDrag, endControlDrag } from './control-drag-lock.js'
import { fractionOf, snapValue, valueAt } from './slider-model.js'

type KeyDownEvent = Parameters<NonNullable<ViewProps['onKeyDown']>>[0]

type ResponderName =
  | 'onStartShouldSetResponder'
  | 'onMoveShouldSetResponder'
  | 'onResponderTerminationRequest'
  | 'onResponderGrant'
  | 'onResponderMove'
  | 'onResponderRelease'
  | 'onResponderTerminate'

interface Drag {
  /** Where on the track the finger went down (0..1), and where on the page that was. */
  readonly start: number
  readonly pageX: number
  readonly value: number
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
  const [drag, setDrag] = useState<Drag | null>(null)
  const range = useMemo(() => ({ min, max, step }), [min, max, step])
  const locked = useRef(false)
  const release = (): void => {
    if (!locked.current) return
    locked.current = false
    endControlDrag()
  }
  useEffect(() => release, [])

  const travel = width - THUMB
  const show = (next: Drag | null): void => {
    setDrag(next)
    onPreview?.(next?.value ?? null)
  }
  /** Where the finger is on the page, from where it went down: a move that is skipped is made up by the next. */
  const under = (from: Drag, pageX: number): number => valueAt(from.start + (pageX - from.pageX) / travel, range)
  const live = (): boolean => !disabled && travel > 0
  const touch: Pick<ViewProps, ResponderName> = {
    onStartShouldSetResponder: live,
    onMoveShouldSetResponder: live,
    onResponderTerminationRequest: () => false,
    onResponderGrant: ({ nativeEvent }) => {
      locked.current = true
      beginControlDrag()
      const start = (nativeEvent.locationX - THUMB / 2) / travel
      show({ start, pageX: nativeEvent.pageX, value: valueAt(start, range) })
    },
    onResponderMove: ({ nativeEvent }) => {
      if (drag !== null) show({ ...drag, value: under(drag, nativeEvent.pageX) })
    },
    onResponderRelease: ({ nativeEvent }) => {
      release()
      show(null)
      if (drag !== null) onCommit(under(drag, nativeEvent.pageX))
    },
    // Taken away before it was let go: nothing was chosen.
    onResponderTerminate: () => {
      release()
      show(null)
    },
  }

  const shown = drag?.value ?? value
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
      accessibilityValue={{ min, max, ...(shown === null ? {} : { now: shown }), text: valueText }}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event: AccessibilityActionEvent) => nudge(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      style={[styles.touch, disabled ? styles.disabled : null]}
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

const styles = StyleSheet.create({
  touch: { height: CONTROL.md, justifyContent: 'center' },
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
