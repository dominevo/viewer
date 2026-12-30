// @vitest-environment jsdom
/**
 * The drag of a control an app draws (planning#1696): which finger is taken, what a drag ends, what stands still meanwhile,
 * and every way it stops with nothing sent.
 */
import React from 'react'
import { Pressable, View } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

import { emitAppState } from '../../../testing/app-state-control.js'
import { deliverLayoutTo } from '../../../testing/layout-control.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { isControlDragActive } from '../control-drag-lock.js'
import { KitScreenScroll } from '../KitScreenScroll.js'
import { useValueDrag, type ValueDrag, type ValueDragOptions } from '../use-value-drag.js'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  setTestPlatform('ios')
})

const SIDE = 200
let drag: ValueDrag

function Tile({ onPress, onLongPress, ...options }: ValueDragOptions & { readonly onPress?: () => void; readonly onLongPress?: () => void }): React.ReactElement {
  drag = useValueDrag(options)
  return React.createElement(
    KitScreenScroll,
    { testID: 'page' },
    React.createElement(View, { ...drag.bind({ borderRadius: 24 }), testID: 'tile' }, React.createElement(Pressable, { testID: 'press', onPress, onLongPress })),
  )
}

function mount(options: Partial<ValueDragOptions> = {}) {
  const calls = { onCommit: vi.fn(), onPreview: vi.fn(), onPress: vi.fn(), onLongPress: vi.fn() }
  const props = { value: 40, min: 0, max: 100, step: 1, label: 'Applique', valueText: '40%', ...calls, ...options }
  const view = render(React.createElement(Tile, props))
  const tile = screen.getByTestId('tile')
  act(() => deliverLayoutTo(tile, { width: SIDE, height: SIDE }))
  return { ...calls, tile, press: screen.getByTestId('press'), unmount: view.unmount }
}

const at = (clientX: number, clientY: number) => ({ clientX, clientY, button: 0, buttons: 1, detail: 1 })
const down = (node: Element, x: number, y: number): boolean => fireEvent.mouseDown(node, at(x, y))
const move = (node: Element, x: number, y: number): boolean => fireEvent.mouseMove(node, at(x, y))
/** What a browser does at the release: the click comes after it, however far the mouse went. */
const up = (node: Element, x: number, y: number): void => {
  fireEvent.mouseUp(node, at(x, y))
  fireEvent.click(node, at(x, y))
}
const finger = (identifier: number, target: Element, x: number) => ({ identifier, target, clientX: x, clientY: 20, pageX: x, pageY: 20, force: 1 })
const scrolls = (): boolean => getComputedStyle(screen.getByTestId('page')).touchAction !== 'none'

describe('a value dragged on a tile', () => {
  it('sideways takes the finger: news at each value, one command at the release, from the value there was', () => {
    const { press, onPreview, onCommit } = mount()
    down(press, 150, 20)
    expect(drag.dragging).toBe(false)
    move(press, 170, 22)
    expect(drag).toMatchObject({ dragging: true, shown: 50, fraction: 0.5 })
    move(press, 170, 30)
    move(press, 190, 30)
    expect(onCommit).not.toHaveBeenCalled()
    up(press, 190, 30)
    expect(onPreview.mock.calls).toEqual([[50], [60], [null]])
    expect(onCommit.mock.calls).toEqual([[60]])
    expect(drag).toMatchObject({ dragging: false, shown: 40 })
  })

  it('up or down it scrolls: nothing moves, nothing is held, also when it goes sideways later', () => {
    const { press, onPreview, onCommit } = mount()
    down(press, 50, 20)
    move(press, 52, 40)
    move(press, 150, 44)
    expect(isControlDragActive()).toBe(false)
    up(press, 150, 44)
    expect(onPreview).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('upright, up is more, and sideways is not the drag', () => {
    const { press, onCommit } = mount({ axis: 'y' })
    down(press, 50, 150)
    move(press, 80, 148)
    expect(drag.dragging).toBe(false)
    up(press, 80, 148)
    down(press, 50, 150)
    move(press, 52, 110)
    expect(drag.shown).toBe(60)
    up(press, 52, 110)
    expect(onCommit.mock.calls).toEqual([[60]])
  })

  it('begins at the place touched when asked, also from an unknown value', () => {
    const { tile, onCommit } = mount({ axis: 'y', start: 'finger', value: null, inset: 10 })
    expect(drag).toMatchObject({ shown: null, fraction: null })
    down(tile, 50, 100)
    move(tile, 50, 82)
    up(tile, 50, 82)
    // The middle, then 18 of the 180 between the insets.
    expect(onCommit.mock.calls).toEqual([[60]])
  })

  it('an unknown value has nowhere to begin: no jump to a made-up one', () => {
    const { press, onCommit, onPreview } = mount({ value: null })
    down(press, 50, 20)
    move(press, 150, 20)
    up(press, 150, 20)
    expect(onPreview).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('does not move while disabled', () => {
    const { press, onCommit } = mount({ disabled: true })
    down(press, 50, 20)
    move(press, 150, 20)
    up(press, 150, 20)
    expect(onCommit).not.toHaveBeenCalled()
  })
})

describe('the press of what is drawn on it', () => {
  it('a tap is still a tap', () => {
    const { press, onPress, onCommit } = mount()
    down(press, 50, 20)
    move(press, 53, 21)
    up(press, 53, 21)
    expect(onPress).toHaveBeenCalledTimes(1)
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('a drag is no tap, in a browser too, and the next tap is one again', () => {
    setTestPlatform('web')
    const { press, onPress } = mount()
    down(press, 50, 20)
    move(press, 90, 20)
    up(press, 90, 20)
    expect(onPress).not.toHaveBeenCalled()
    fireEvent(press, new Event('pointerdown', { bubbles: true }))
    down(press, 50, 20)
    up(press, 50, 20)
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('a drag that began ends the long press', () => {
    vi.useFakeTimers()
    const { press, onLongPress } = mount()
    down(press, 50, 20)
    move(press, 70, 20)
    act(() => vi.advanceTimersByTime(2000))
    expect(onLongPress).not.toHaveBeenCalled()
    up(press, 70, 20)
  })

  it('after a long press that opened something, `cancel` leaves the same finger nothing to drag', () => {
    vi.useFakeTimers()
    const { press, onLongPress, onCommit } = mount()
    onLongPress.mockImplementation(() => drag.cancel())
    down(press, 50, 20)
    act(() => vi.advanceTimersByTime(2000))
    expect(onLongPress).toHaveBeenCalledTimes(1)
    move(press, 120, 20)
    up(press, 120, 20)
    expect(onCommit).not.toHaveBeenCalled()
  })
})

describe('the page around it', () => {
  it('holds still from the first movement of the drag to its end', () => {
    const { press } = mount()
    expect(scrolls()).toBe(true)
    down(press, 50, 20)
    expect(scrolls()).toBe(true)
    move(press, 90, 20)
    expect(scrolls()).toBe(false)
    up(press, 90, 20)
    expect(scrolls()).toBe(true)
  })

  it('is given back when the control goes away in the middle', () => {
    const { press, unmount } = mount()
    down(press, 50, 20)
    move(press, 90, 20)
    expect(isControlDragActive()).toBe(true)
    unmount()
    expect(isControlDragActive()).toBe(false)
  })
})

describe('a drag that is stopped puts the old value back and sends nothing', () => {
  const begin = () => {
    const mounted = mount()
    down(mounted.press, 50, 20)
    move(mounted.press, 90, 20)
    expect(drag.shown).toBe(60)
    return mounted
  }
  const stopped = ({ press, onCommit, onPreview }: ReturnType<typeof mount>): void => {
    expect(drag).toMatchObject({ dragging: false, shown: 40 })
    expect(onPreview).toHaveBeenLastCalledWith(null)
    expect(isControlDragActive()).toBe(false)
    // The same finger can do no more.
    const news = onPreview.mock.calls.length
    move(press, 130, 20)
    up(press, 130, 20)
    expect(onPreview).toHaveBeenCalledTimes(news)
    expect(onCommit).not.toHaveBeenCalled()
  }

  it('by a call', () => {
    const mounted = begin()
    act(() => drag.cancel())
    stopped(mounted)
  })

  it('by the app leaving the screen', () => {
    const mounted = begin()
    act(() => emitAppState('inactive'))
    stopped(mounted)
  })
})

describe('without a finger', () => {
  it('is one adjustable element with its value in words, and moves a step at a time', () => {
    const { tile, onCommit } = mount({ step: 5 })
    expect(tile.getAttribute('role')).toBe('slider')
    expect(tile.getAttribute('aria-label')).toBe('Applique')
    expect(['now', 'min', 'max', 'text'].map((part) => tile.getAttribute(`aria-value${part}`))).toEqual(['40', '0', '100', '40%'])
    const { onAccessibilityAction, accessibilityActions } = drag.bind()
    expect(accessibilityActions?.map((a) => a.name)).toEqual(['increment', 'decrement'])
    expect(onAccessibilityAction).toBeDefined()
    fireEvent.keyDown(tile, { key: 'ArrowUp' })
    fireEvent.keyDown(tile, { key: 'ArrowLeft' })
    expect(onCommit.mock.calls).toEqual([[45], [35]])
  })

  it('does what a tap does by Enter, by the double tap of iOS and by the action of Android', () => {
    const onActivate = vi.fn()
    const { tile } = mount({ onActivate })
    fireEvent.keyDown(tile, { key: 'Enter' })
    drag.bind().onAccessibilityTap?.()
    expect(onActivate).toHaveBeenCalledTimes(2)
    setTestPlatform('android')
    expect(drag.bind().accessibilityActions?.map((a) => a.name)).toContain('activate')
  })
})

// Last: for a while after a touch the responder system takes a mouse for the browser's echo of it.
describe('real touches', () => {
  it('on a phone an upright one holds it from the touch, and a tap gives it back', () => {
    const { press } = mount({ axis: 'y' })
    const one = finger(1, press, 50)
    fireEvent.touchStart(press, { touches: [one], changedTouches: [one] })
    expect(scrolls()).toBe(false)
    fireEvent.touchEnd(press, { touches: [], changedTouches: [one] })
    expect(scrolls()).toBe(true)
  })

  it('by a second finger, on the tile or elsewhere', () => {
    const { press, onCommit } = mount()
    const page = screen.getByTestId('page')
    fireEvent.touchStart(press, { touches: [finger(1, press, 50)], changedTouches: [finger(1, press, 50)] })
    fireEvent.touchMove(press, { touches: [finger(1, press, 90)], changedTouches: [finger(1, press, 90)] })
    expect(drag.shown).toBe(60)
    fireEvent.touchStart(page, { touches: [finger(1, press, 90), finger(2, page, 10)], changedTouches: [finger(2, page, 10)] })
    expect(drag).toMatchObject({ dragging: false, shown: 40 })
    fireEvent.touchEnd(page, { touches: [finger(1, press, 90)], changedTouches: [finger(2, page, 10)] })
    fireEvent.touchMove(press, { touches: [finger(1, press, 120)], changedTouches: [finger(1, press, 120)] })
    fireEvent.touchEnd(press, { touches: [], changedTouches: [finger(1, press, 120)] })
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('an upright one that goes away under a resting finger gives the page back', () => {
    const { press, unmount } = mount({ axis: 'y' })
    const one = finger(1, press, 50)
    fireEvent.touchStart(press, { touches: [one], changedTouches: [one] })
    expect(isControlDragActive()).toBe(true)
    unmount()
    expect(isControlDragActive()).toBe(false)
  })
})
