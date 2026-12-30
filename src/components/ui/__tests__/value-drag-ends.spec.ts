// @vitest-environment jsdom
/**
 * How a drag ends, and who can use the control (planning#1696): a touched child that a live update replaces, a control that
 * is disabled, what the system and a second finger do, and the values each way of moving it lands on.
 */
import React from 'react'
import { Pressable, StyleSheet, View, type AccessibilityActionEvent, type GestureResponderEvent } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

import { emitAppState } from '../../../testing/app-state-control.js'
import { deliverLayoutTo } from '../../../testing/layout-control.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { endControlDrag, isControlDragActive } from '../control-drag-lock.js'
import { useValueDrag, type ValueDrag, type ValueDragOptions } from '../use-value-drag.js'

afterEach(() => {
  cleanup()
  granted = []
  vi.useRealTimers()
  setTestPlatform('ios')
  // A spec that fails leaves nothing held for the next one.
  while (isControlDragActive()) endControlDrag()
})

const SIDE = 200
/** Longer than a finger can hold the page after what it touched is gone. */
const SOON = 150
let drag: ValueDrag
/** What the control answered each time it was given the finger. */
let granted: unknown[] = []
/** A child that is drawn anew by itself: the control around it does not render. */
let redrawChild: () => void

function Child({ onPress }: { readonly onPress?: () => void }): React.ReactElement {
  const [turn, setTurn] = React.useState(0)
  React.useLayoutEffect(() => {
    redrawChild = () => setTurn((t) => t + 1)
  }, [])
  return React.createElement(Pressable, { key: turn, testID: 'press', onPress })
}

interface TileProps extends ValueDragOptions {
  readonly onPress?: () => void
  /** Another one = another child, or another box. */
  readonly child?: string
  readonly box?: string
}

function Tile({ onPress, child = 'a', box = 'a', ...options }: TileProps): React.ReactElement {
  const mine = useValueDrag(options)
  React.useLayoutEffect(() => {
    drag = mine
  })
  const bound = mine.bind()
  const onResponderGrant = (event: GestureResponderEvent): void => {
    granted = [...granted, bound.onResponderGrant?.(event)]
  }
  return React.createElement(View, { key: box, ...bound, onResponderGrant, testID: 'tile' }, React.createElement(Child, { key: child, onPress }))
}

function mount(over: Partial<TileProps> = {}) {
  const calls = { onCommit: vi.fn(), onPreview: vi.fn(), onActivate: vi.fn() }
  const props: TileProps = { value: 40, min: 0, max: 100, step: 1, label: 'Lamp', valueText: '40%', ...calls, ...over }
  const view = render(React.createElement(Tile, props))
  const tile = screen.getByTestId('tile')
  act(() => deliverLayoutTo(tile, { width: SIDE, height: SIDE }))
  const update = (next: Partial<TileProps>): void => view.rerender(React.createElement(Tile, { ...props, ...next }))
  return { ...calls, tile, press: screen.getByTestId('press'), update }
}

interface Finger {
  readonly identifier: number
  readonly target: Element
  readonly clientX: number
  readonly clientY: number
  readonly pageX: number
  readonly pageY: number
  readonly force: number
}
const finger = (target: Element, x: number, y = 100, identifier = 1): Finger => ({ identifier, target, clientX: x, clientY: y, pageX: x, pageY: y, force: 1 })
const start = (one: Finger): boolean => fireEvent.touchStart(one.target, { touches: [one], changedTouches: [one] })
const move = (one: Finger, ...others: readonly Finger[]): boolean => fireEvent.touchMove(one.target, { touches: [one, ...others], changedTouches: [one] })
const end = (one: Finger): boolean => fireEvent.touchEnd(one.target, { touches: [], changedTouches: [one] })
const taken = (one: Finger): boolean => fireEvent.touchCancel(one.target, { touches: [], changedTouches: [one] })

describe('the page is given back when what was touched is gone', () => {
  it.each([
    ['the child', { child: 'b' }],
    ['the box', { box: 'b' }],
  ])('by a finger that rests on an upright one: %s was replaced', (_what, next) => {
    const { press, update, onCommit } = mount({ axis: 'y' })
    start(finger(press, 50))
    expect(isControlDragActive()).toBe(true)
    update(next)
    expect(isControlDragActive()).toBe(false)
    end(finger(press, 50, 20))
    expect(onCommit).not.toHaveBeenCalled()
  })

  it.each([
    ['resting', 'y' as const, 100],
    ['dragging', 'y' as const, 60],
    ['dragging sideways', 'x' as const, 100],
  ])('also when the child changed by itself, and nothing else was drawn: %s', (how, axis, y) => {
    vi.useFakeTimers()
    const { press, onCommit, onPreview } = mount({ axis })
    start(finger(press, 50))
    if (how !== 'resting') move(finger(press, axis === 'x' ? 90 : 50, y))
    expect(isControlDragActive()).toBe(true)
    act(() => redrawChild())
    act(() => vi.advanceTimersByTime(SOON))
    expect(isControlDragActive()).toBe(false)
    expect(drag).toMatchObject({ dragging: false, shown: 40 })
    if (how !== 'resting') expect(onPreview).toHaveBeenLastCalledWith(null)
    end(finger(press, 90, y))
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('and a finger that rests or drags for long on what is still there keeps it', () => {
    vi.useFakeTimers()
    const { press, update, onCommit } = mount({ axis: 'y' })
    start(finger(press, 50))
    act(() => vi.advanceTimersByTime(5000))
    update({ valueText: '41%' })
    expect(isControlDragActive()).toBe(true)
    move(finger(press, 50, 60))
    act(() => vi.advanceTimersByTime(5000))
    end(finger(press, 50, 60))
    expect(onCommit.mock.calls).toEqual([[60]])
    expect(isControlDragActive()).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('when the app leaves the screen under a finger that rests', () => {
    const { press } = mount({ axis: 'y' })
    start(finger(press, 50))
    act(() => emitAppState('inactive'))
    expect(isControlDragActive()).toBe(false)
  })

  it('when the system takes a touch that was no drag yet', () => {
    const { press, onCommit } = mount({ axis: 'y' })
    start(finger(press, 50))
    taken(finger(press, 50))
    expect(isControlDragActive()).toBe(false)
    expect(onCommit).not.toHaveBeenCalled()
  })
})

/** One of the events a view is asked with. */
function anEvent(): GestureResponderEvent {
  const seen: GestureResponderEvent[] = []
  const onStartShouldSetResponder = (event: GestureResponderEvent): boolean => {
    seen.push(event)
    return false
  }
  const { unmount } = render(React.createElement(View, { testID: 'probe', onStartShouldSetResponder }))
  const one = finger(screen.getByTestId('probe'), 50)
  start(one)
  end(one)
  unmount()
  const [event] = seen
  if (event === undefined) throw new Error('the view was not asked')
  return event
}

describe('what the system and a second finger can do to a drag', () => {
  it('the system takes the touch away: nothing is sent', () => {
    const { press, onCommit } = mount()
    start(finger(press, 50))
    move(finger(press, 90))
    expect(drag.shown).toBe(60)
    taken(finger(press, 90))
    expect(drag).toMatchObject({ dragging: false, shown: 40 })
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('a second finger that is only seen in a movement ends it', () => {
    const { press, onCommit } = mount()
    start(finger(press, 50))
    move(finger(press, 90))
    move(finger(press, 110), finger(press, 10, 100, 2))
    expect(drag).toMatchObject({ dragging: false, shown: 40 })
    end(finger(press, 110))
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('nobody else may take the finger from a drag, and a scroll view of Android is kept off it', () => {
    const { press } = mount()
    const event = anEvent()
    start(finger(press, 50))
    move(finger(press, 90))
    expect(drag.dragging).toBe(true)
    expect(granted).toEqual([true])
    expect(drag.bind().onResponderTerminationRequest?.(event)).toBe(false)
  })

  it('a control that is disabled in the middle of a drag sends nothing at the release', () => {
    const { press, update, onCommit } = mount()
    start(finger(press, 50))
    move(finger(press, 90))
    update({ disabled: true })
    end(finger(press, 90))
    expect(onCommit).not.toHaveBeenCalled()
    expect(isControlDragActive()).toBe(false)
  })
})

describe('in a browser', () => {
  it.each([
    ['x' as const, 'pan-y'],
    ['y' as const, 'pan-x'],
  ])('the page keeps the scroll across the axis %s, and no words are selected', (axis, touchAction) => {
    setTestPlatform('web')
    mount({ axis })
    expect(StyleSheet.flatten(drag.bind().style)).toMatchObject({ touchAction, userSelect: 'none' })
  })

  it('a finger that rests holds nothing: the page is kept still by the style', () => {
    setTestPlatform('web')
    const { press } = mount({ axis: 'y' })
    start(finger(press, 50))
    expect(isControlDragActive()).toBe(false)
    end(finger(press, 50))
  })
})

const action = (actionName: string): AccessibilityActionEvent => ({ ...anEvent(), nativeEvent: { actionName } })

describe('without a finger', () => {
  it('a screen reader steps up by `increment` and down by `decrement`', () => {
    const { onCommit } = mount({ step: 5 })
    drag.bind().onAccessibilityAction?.(action('increment'))
    drag.bind().onAccessibilityAction?.(action('decrement'))
    expect(onCommit.mock.calls).toEqual([[45], [35]])
  })

  it('the action of Android does what a tap does', () => {
    setTestPlatform('android')
    const { onActivate, onCommit } = mount()
    drag.bind().onAccessibilityAction?.(action('activate'))
    expect(onActivate).toHaveBeenCalledTimes(1)
    expect(onCommit).not.toHaveBeenCalled()
  })

  it.each(['ios', 'android', 'web'] as const)('disabled, it does nothing whichever way it is used, and says so: %s', (os) => {
    setTestPlatform(os)
    const { tile, onActivate, onCommit } = mount({ disabled: true })
    expect(tile.getAttribute('aria-disabled')).toBe('true')
    for (const key of ['Enter', ' ', 'ArrowUp', 'ArrowLeft']) fireEvent.keyDown(tile, { key })
    const { onAccessibilityTap, onAccessibilityAction, accessibilityActions, style } = drag.bind()
    onAccessibilityTap?.()
    for (const name of ['activate', 'increment', 'decrement']) onAccessibilityAction?.(action(name))
    expect(onActivate).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
    expect(accessibilityActions?.map((a) => a.name)).not.toContain('activate')
    // Nor does a press drawn on it: a phone turns a double tap nobody answers into a touch in the middle.
    expect(StyleSheet.flatten(style)).toMatchObject({ pointerEvents: 'box-only' })
  })

  it('enabled, it is not said to be disabled, and what is drawn on it can be pressed', () => {
    const { tile } = mount()
    expect(tile.getAttribute('aria-disabled')).not.toBe('true')
    expect(StyleSheet.flatten(drag.bind().style)).not.toHaveProperty('pointerEvents')
  })
})
