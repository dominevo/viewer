/**
 * useToolbarDrag — move the wall's toolbar the way the on-demand window moves:
 * a ghost follows the finger, a dashed anchor shows the side and the spot it
 * will land on, and the release snaps the bar there.
 *
 * It starts with a LONG PRESS on the bar, so a tap still reaches its buttons.
 * The long press is the buttons' own (`Pressable` `onLongPress`, the same on a
 * finger and on a mouse), reported through `longPress`; once it has fired, the
 * bar's PanResponder CAPTURES the next move and the button that held the touch
 * is cancelled. A press that matured and is released without moving presses
 * nothing: `guardPress` swallows the tap that would follow it, and `pressEnd`
 * puts the bar back down.
 *
 * Where it lands is the pure `nearestToolbarAnchor`; this file is only the
 * gesture.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PanResponder, type PanResponderInstance } from 'react-native'
import { useSharedValue } from 'react-native-reanimated'
import {
  nearestToolbarAnchor,
  type ToolbarAnchor,
  type ToolbarEdge,
  type ToolbarRect,
  type ToolbarSize,
} from '../../grid/grid-toolbar-placement.js'

/** How long the finger rests on the bar before it can be dragged. */
export const TOOLBAR_LONG_PRESS_MS = 500
/** The click that ends a matured press fires in the same event turn as the
 *  release (a few ms on a finger, none on a mouse), so the press only has to
 *  stay "spent" for a beat; longer would eat a real tap that follows. */
const SPENT_PRESS_MS = 50

export interface ToolbarDragInput {
  /** Off while docked or without a way to store the result. */
  readonly enabled: boolean
  readonly edge: ToolbarEdge | null
  /** Where the bar rests now. */
  readonly rect: ToolbarRect | null
  readonly container: ToolbarSize | null
  /** The bar's long side — what the anchor maths needs. */
  readonly length: number
  readonly onArm: () => void
  readonly onDrop: (anchor: ToolbarAnchor) => void
}

export interface ToolbarDrag {
  /** Spread on the bar's outer view. */
  readonly handlers: PanResponderInstance['panHandlers']
  /** A button (or the bar's own surface) was held for `TOOLBAR_LONG_PRESS_MS`. */
  readonly longPress: () => void
  /** The finger left a button: a matured press that never moved ends here. */
  readonly pressEnd: () => void
  /** The press has matured (the bar is lifted) — draw the anchor. */
  readonly armed: boolean
  /** Where a release would land right now; null when not armed. */
  readonly target: ToolbarAnchor | null
  /** Transform of the bar while it follows the finger. */
  readonly dragX: ReturnType<typeof useSharedValue<number>>
  readonly dragY: ReturnType<typeof useSharedValue<number>>
  /** Wrap a button's press: nothing happens while the press is spent. */
  readonly guardPress: (press: () => void) => () => void
}

function sameAnchor(a: ToolbarAnchor | null, b: ToolbarAnchor | null): boolean {
  return a === b || (a !== null && b !== null && a.position === b.position && a.offset === b.offset)
}

export function useToolbarDrag(input: ToolbarDragInput): ToolbarDrag {
  const { enabled, rect, container, length, onArm, onDrop } = input
  const [armed, setArmed] = useState(false)
  const [target, setTarget] = useState<ToolbarAnchor | null>(null)
  const dragX = useSharedValue<number>(0)
  const dragY = useSharedValue<number>(0)

  const spentTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Read by the responder callbacks, which PanResponder.create freezes.
  const armedRef = useRef(false)
  const draggingRef = useRef(false)
  const spentRef = useRef(false)
  const live = useRef({ rect, container, length, onArm, onDrop, enabled })
  live.current = { rect, container, length, onArm, onDrop, enabled }

  const disarm = useCallback(() => {
    armedRef.current = false
    draggingRef.current = false
    setArmed(false)
    setTarget(null)
    dragX.set(0)
    dragY.set(0)
  }, [dragX, dragY])

  useEffect(
    () => () => {
      if (spentTimer.current !== null) clearTimeout(spentTimer.current)
    },
    [],
  )

  const spendPress = useCallback(() => {
    spentRef.current = true
    if (spentTimer.current !== null) clearTimeout(spentTimer.current)
    spentTimer.current = setTimeout(() => {
      spentRef.current = false
    }, SPENT_PRESS_MS)
  }, [])

  const landing = useCallback((dx: number, dy: number): ToolbarAnchor | null => {
    const { rect: r, container: c, length: len } = live.current
    if (r === null || c === null) return null
    return nearestToolbarAnchor({
      center: { x: r.x + r.width / 2 + dx, y: r.y + r.height / 2 + dy },
      length: len,
      container: c,
    })
  }, [])

  const responder = useMemo(
    () =>
      PanResponder.create({
        // Only a matured press may take the touch from the button under it.
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: () => armedRef.current,
        // The capture decision is also the moment the drag begins: the button
        // that held the touch is released a beat before the grant, and its
        // `pressEnd` must already know a drag is under way.
        onMoveShouldSetPanResponderCapture: () => {
          if (!armedRef.current) return false
          draggingRef.current = true
          return true
        },
        onPanResponderGrant: () => {
          dragX.set(0)
          dragY.set(0)
        },
        onPanResponderMove: (_e, g) => {
          dragX.set(g.dx)
          dragY.set(g.dy)
          const next = landing(g.dx, g.dy)
          setTarget((prev) => (sameAnchor(prev, next) ? prev : next))
        },
        onPanResponderRelease: (_e, g) => {
          const anchor = landing(g.dx, g.dy)
          disarm()
          spendPress()
          if (anchor !== null) live.current.onDrop(anchor)
        },
        onPanResponderTerminate: () => {
          disarm()
          spendPress()
        },
        onPanResponderTerminationRequest: () => !armedRef.current,
      }),
    [dragX, dragY, landing, disarm, spendPress],
  )

  const longPress = useCallback(() => {
    if (!live.current.enabled || armedRef.current) return
    armedRef.current = true
    spentRef.current = true
    setArmed(true)
    setTarget(landing(0, 0))
    live.current.onArm()
  }, [landing])

  const pressEnd = useCallback(() => {
    // A drag in progress owns the end; only a press that matured and never
    // moved ends here.
    if (draggingRef.current || !armedRef.current) return
    disarm()
    spendPress()
  }, [disarm, spendPress])

  const guardPress = useCallback(
    (press: () => void) => () => {
      if (spentRef.current) return
      press()
    },
    [],
  )

  return { handlers: responder.panHandlers, longPress, pressEnd, armed, target, dragX, dragY, guardPress }
}
