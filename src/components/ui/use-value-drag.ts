/**
 * use-value-drag — a value dragged on a box: the slider's own gesture, for a control drawn by somebody else (a tile whose fill
 * is its level, a tall slider in a sheet). The rules of the finger are in `use-control-drag`.
 */
import { useMemo, useState } from 'react'
import { Platform, StyleSheet, type LayoutChangeEvent, type StyleProp, type ViewProps, type ViewStyle } from 'react-native'

import { adjustableProps } from './adjustable-props.js'
import { fractionOf, gestureOf, valueAt, type DragAxis } from './slider-model.js'
import { useControlDrag } from './use-control-drag.js'

export interface ValueDragOptions {
  /** `null` = unknown: nothing is shown for it and no step can be taken from it. */
  readonly value: number | null
  readonly min: number
  readonly max: number
  readonly step: number
  /** `x`: more to the right. `y`: more is up. */
  readonly axis?: DragAxis
  /**
   * Where a drag begins. `value`: at the value there is, so a finger put down anywhere makes no jump; an unknown value cannot
   * be dragged. `finger`: at the place that is touched, for an unknown value too; on a phone that place is measured in the
   * innermost view, so everything inside must take no touch.
   */
  readonly start?: 'value' | 'finger'
  /** Points at each end that are not part of the way: half a thumb. */
  readonly inset?: number
  readonly label: string
  readonly valueText: string
  /** Nothing answers: no drag, no step, no `onActivate`, and no press of what is drawn inside. */
  readonly disabled?: boolean
  /** Each new value under the finger; `null` when the drag is over, sent or not. */
  readonly onPreview?: (value: number | null) => void
  /** Once, at the release; and for each step of a screen reader or an arrow. */
  readonly onCommit: (value: number) => void
  /** What a tap does, for who cannot tap: the double tap of a screen reader, Enter and Space. */
  readonly onActivate?: () => void
}

export interface ValueDrag {
  /** The props of the box that is dragged, its style included. */
  readonly bind: (style?: StyleProp<ViewStyle>) => ViewProps
  /** The value under the finger, else the one that was given. */
  readonly shown: number | null
  /** `shown` as a part of the way, 0 to 1. */
  readonly fraction: number | null
  readonly dragging: boolean
  /** How long the box is along the axis; 0 before it is measured. */
  readonly length: number
  /** Ends the gesture, begun or not: the old value is back and nothing is sent. */
  readonly cancel: () => void
}

export function useValueDrag(options: ValueDragOptions): ValueDrag {
  const { value, min, max, step, axis = 'x', start = 'value', inset = 0, label, valueText, disabled = false, onPreview, onCommit, onActivate } = options
  const [length, setLength] = useState(0)
  const [dragged, setDragged] = useState<number | null>(null)
  const range = useMemo(() => ({ min, max, step }), [min, max, step])
  const upright = axis === 'y'
  const travel = length - 2 * inset

  const { handlers, cancel } = useControlDrag<number, number>({
    enabled: !disabled && travel > 0,
    begin: ({ x, y }) => {
      if (start === 'value') return value === null ? null : fractionOf(value, range)
      return ((upright ? length - y : x) - inset) / travel
    },
    meaning: (dx, dy) => gestureOf(dx, dy, axis),
    // From where the finger went down: a move that is skipped is made up by the next.
    under: (from, dx, dy) => valueAt(from + (upright ? -dy : dx) / travel, range),
    same: Object.is,
    onPreview: (next) => {
      setDragged(next)
      onPreview?.(next)
    },
    onCommit,
    holdsPage: upright,
  })

  const shown = dragged ?? value
  const bind = (style?: StyleProp<ViewStyle>): ViewProps => ({
    ...handlers,
    ...adjustableProps({ ...range, label, valueText, value, shown, disabled, onStep: onCommit, onActivate }),
    onLayout: ({ nativeEvent }: LayoutChangeEvent) => setLength(upright ? nativeEvent.layout.height : nativeEvent.layout.width),
    // A phone turns a double tap that nobody answers into a touch in the middle: a press inside may not get it.
    style: [style, webTouch(axis), disabled ? styles.shut : null],
  })
  return { bind, shown, fraction: shown === null ? null : fractionOf(shown, range), dragging: dragged !== null, length, cancel }
}

type WebTouch = ViewStyle & { readonly touchAction?: 'pan-x' | 'pan-y'; readonly userSelect?: 'none' }

/** In a browser the page keeps the scroll across the axis, and a drag selects no words. */
function webTouch(axis: DragAxis): WebTouch {
  if (Platform.OS !== 'web') return {}
  return { touchAction: axis === 'y' ? 'pan-x' : 'pan-y', userSelect: 'none' }
}

const styles = StyleSheet.create({
  shut: { pointerEvents: 'box-only' },
})
