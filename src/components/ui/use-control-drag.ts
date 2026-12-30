/**
 * use-control-drag — the finger on a control that is dragged, in a page that scrolls: the one gesture of the slider, of a
 * tile an app draws and of the climate dial.
 *
 * A finger put down has not chosen yet. Only when its movement means a drag does the control take it, hold the control lock
 * (the sheet and the scroll around it stand still) and end the press of whatever is drawn on it. The value is sent once, at
 * the release. A second finger, the app leaving the screen, `cancel` or the system taking the touch away send nothing.
 *
 * The end of a touch may never come. A phone and a browser send it to the view that was touched, and it reaches the control
 * by bubbling from there: when a live update has removed that view, React Native has no instance to give the event to
 * (`UIManagerBinding::dispatchEventToJS`, the same for iOS and Android) and a browser fires it on a node outside the page.
 * So for as long as the page is held, the touched view is asked whether it is still there: `isConnected`, which is of the
 * nodes of both. Gone = the gesture is lost: the page is free and nothing is sent.
 */
import { useEffect, useRef } from 'react'
import { AppState, Platform, type GestureResponderEvent, type ViewProps } from 'react-native'

import { beginControlDrag, endControlDrag } from './control-drag-lock.js'
import { swallowDragClick } from './drag-click-guard.js'

type HandlerName =
  | 'onStartShouldSetResponderCapture'
  | 'onMoveShouldSetResponder'
  | 'onResponderTerminationRequest'
  | 'onResponderGrant'
  | 'onResponderStart'
  | 'onResponderMove'
  | 'onResponderRelease'
  | 'onResponderTerminate'
  | 'onTouchEnd'
  | 'onTouchCancel'

export type ControlDragHandlers = Pick<ViewProps, HandlerName>

/** A place on the control. */
export interface TouchPlace {
  readonly x: number
  readonly y: number
}

export interface ControlDragOptions<Start, Value> {
  readonly enabled: boolean
  /** What a finger put down there holds; `null` = nothing, and the touch is not the control's. */
  readonly begin: (place: TouchPlace) => Start | null
  /** What a movement means; `scroll` gives the finger up for as long as it is down. */
  readonly meaning: (dx: number, dy: number) => 'slide' | 'scroll' | null
  /** The value after a movement of `dx`, `dy` from where the finger went down. */
  readonly under: (start: Start, dx: number, dy: number) => Value
  readonly same: (a: Value, b: Value) => boolean
  /** Each new value; `null` when it is over, sent or not. */
  readonly onPreview: (value: Value | null) => void
  readonly onCommit: (value: Value) => void
  /**
   * The drag goes the way the page scrolls: the page is held from the moment the finger is down, or a native scroll would
   * take it first.
   */
  readonly holdsPage?: boolean
}

export interface ControlDrag {
  readonly handlers: ControlDragHandlers
  readonly cancel: () => void
}

interface Down<Start> {
  /** The view the finger went down on, the innermost one. */
  readonly touched: unknown
  readonly start: Start
  readonly pageX: number
  readonly pageY: number
}

/** How often it is asked, for a view that went away without the control being drawn again. */
const ASK_MS = 100

const isGone = (view: unknown): boolean => typeof view === 'object' && view !== null && Reflect.get(view, 'isConnected') === false

const several = ({ nativeEvent }: GestureResponderEvent): boolean => nativeEvent.touches.length > 1

export function useControlDrag<Start, Value>(options: ControlDragOptions<Start, Value>): ControlDrag {
  const { enabled, begin, meaning, under, same, onPreview, onCommit, holdsPage = false } = options
  /** `null` = no finger, one that is scrolling, or one whose drag was cancelled. */
  const down = useRef<Down<Start> | null>(null)
  /** The value of the drag that is on; `null` = none has begun. */
  const live = useRef<{ readonly value: Value } | null>(null)
  const locked = useRef(false)
  const unwatch = useRef<(() => void) | null>(null)

  const hold = (): void => {
    if (locked.current) return
    locked.current = true
    beginControlDrag()
    const watch = AppState.addEventListener('change', (next) => {
      if (next !== 'active') latest.current()
    })
    const asking = setInterval(() => lose.current(), ASK_MS)
    unwatch.current = () => {
      watch.remove()
      clearInterval(asking)
    }
  }
  const letGo = (): void => {
    unwatch.current?.()
    unwatch.current = null
    if (!locked.current) return
    locked.current = false
    endControlDrag()
  }
  useEffect(() => letGo, [])

  const forget = (): void => {
    const dragging = live.current !== null
    down.current = null
    live.current = null
    letGo()
    if (dragging) onPreview(null)
  }
  const forgetLost = (): void => {
    if (locked.current && isGone(down.current?.touched)) forget()
  }
  /** What the app going away and the clock call: the callbacks of now, not of the moment the drag began. */
  const latest = useRef(forget)
  const lose = useRef(forgetLost)
  useEffect(() => {
    latest.current = forget
    lose.current = forgetLost
    // What removes the touched view is most often an update of the control itself.
    forgetLost()
  })

  const valueAt = (from: Down<Start>, { nativeEvent }: GestureResponderEvent): Value => under(from.start, nativeEvent.pageX - from.pageX, nativeEvent.pageY - from.pageY)
  const show = (value: Value): void => {
    if (live.current !== null && same(live.current.value, value)) return
    live.current = { value }
    onPreview(value)
  }
  /** The finger went up, or was taken, before it became a drag. */
  const leave = (): void => {
    if (live.current === null) forget()
  }

  const handlers: ControlDragHandlers = {
    // On the way down: a press drawn on the control takes the touch, and this is not asked on the way up.
    onStartShouldSetResponderCapture: (event) => {
      forget()
      if (!enabled || several(event)) return false
      const { locationX, locationY, pageX, pageY } = event.nativeEvent
      const start = begin({ x: locationX, y: locationY })
      if (start === null) return false
      down.current = { touched: event.target, start, pageX, pageY }
      // A browser keeps the page still by `touch-action`.
      if (holdsPage && Platform.OS !== 'web') hold()
      return false
    },
    onMoveShouldSetResponder: (event) => {
      const from = down.current
      if (from === null) return false
      const means = several(event) || !enabled ? 'scroll' : meaning(event.nativeEvent.pageX - from.pageX, event.nativeEvent.pageY - from.pageY)
      if (means === 'scroll') forget()
      return means === 'slide'
    },
    onResponderTerminationRequest: () => false,
    onResponderGrant: (event) => {
      if (down.current === null) return true
      hold()
      swallowDragClick()
      show(valueAt(down.current, event))
      // Android: a scroll view around it may not take the touch any more.
      return true
    },
    // Another finger came down while this one drags.
    onResponderStart: forget,
    onResponderMove: (event) => {
      if (down.current === null) return
      if (several(event)) forget()
      else show(valueAt(down.current, event))
    },
    onResponderRelease: (event) => {
      const from = down.current
      forget()
      if (from !== null && enabled) onCommit(valueAt(from, event))
    },
    // Taken away before it was let go: nothing was chosen.
    onResponderTerminate: forget,
    onTouchEnd: leave,
    onTouchCancel: leave,
  }
  return { handlers, cancel: forget }
}
