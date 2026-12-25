/**
 * @vitest-environment jsdom
 *
 * `SwipeRow` and `DataListRow.swipeActions` in the tree (host API 33): what the gesture is allowed to take, the actions a
 * swipe reveals, one open row at a time, and the ways to the same actions without a swipe.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Text } from 'react-native'
import { detectedGestures, type StubGesture } from '../../../testing/native-stubs/gesture-handler.js'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { setTestViewport } from '../../../testing/viewport-control.js'
import type { SwipeAccessibilityProps } from '../swipe-row-model.js'
import { DataListRow, type DataListRowProps } from '../DataListRow.js'
import { SwipeRow } from '../SwipeRow.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

// The web renderer drops the props a native screen reader reads: what a Pressable or a View was given is kept here.
const given: { props: Partial<SwipeAccessibilityProps> & { readonly testID?: string } }[] = []
vi.mock('react-native', async (original) => {
  const rn = await original<typeof import('react-native')>()
  const { createElement } = await import('react')
  return {
    ...rn,
    Pressable: (props: React.ComponentProps<typeof rn.Pressable> & Partial<SwipeAccessibilityProps>) => {
      given.push({ props })
      return createElement(rn.Pressable, props)
    },
    View: (props: React.ComponentProps<typeof rn.View> & Partial<SwipeAccessibilityProps>) => {
      given.push({ props })
      return createElement(rn.View, props)
    },
  }
})

// Every animation a row starts goes through here.
const timing = vi.hoisted(() => vi.fn())
vi.mock('react-native-reanimated', async (original) => {
  const reanimated = await original<typeof import('react-native-reanimated')>()
  return {
    ...reanimated,
    withTiming: (...args: Parameters<typeof reanimated.withTiming>) => {
      timing(args[0])
      return reanimated.withTiming(...args)
    },
  }
})

const read = vi.fn()
const remove = vi.fn()
const actions = [
  { id: 'read', label: 'Mark read', icon: 'check', onPress: read },
  { id: 'delete', label: 'Delete', icon: 'trash', destructive: true, onPress: remove },
]
const wrap = (node: React.ReactElement): React.ReactElement => React.createElement(ThemeProvider, null, node)
const swipe = (id: string, enabled = true): React.ReactElement =>
  React.createElement(SwipeRow, { key: id, actions, enabled, testID: id, children: React.createElement(Text, null, `body-${id}`) })

function latest(): StubGesture {
  const g = detectedGestures.at(-1)
  if (g === undefined) throw new Error('no gesture was detected')
  return g
}
interface PanEvent { readonly translationX: number; readonly velocityX: number }
function fire(gesture: StubGesture, name: string, event: PanEvent): void {
  act(() => {
    const handler = gesture.__handlers[name]
    if (handler === undefined) throw new Error(`no ${name}`)
    Reflect.apply(handler, undefined, [event])
  })
}
/** A whole swipe on the row drawn last. */
function drag(translationX: number, gesture: StubGesture = latest()): void {
  fire(gesture, 'onStart', { translationX: 0, velocityX: 0 })
  fire(gesture, 'onUpdate', { translationX, velocityX: 0 })
  fire(gesture, 'onEnd', { translationX, velocityX: 0 })
}

beforeEach(() => {
  detectedGestures.length = 0
  given.length = 0
  read.mockClear()
  timing.mockClear()
  remove.mockClear()
  setTestPlatform('ios')
  setTestViewport({ width: 390, height: 844 })
})
afterEach(() => {
  cleanup()
  setTestPlatform('web')
})

describe('SwipeRow', () => {
  it('leaves the vertical scroll and the back gesture alone', () => {
    render(wrap(swipe('a')))
    const { __args: args } = latest()
    expect(args['failOffsetY']).toEqual([[-10, 10]])
    // Closed, only a move to the left starts it: one to the right, the system's back gesture, makes it give up.
    expect(args['activeOffsetX']).toEqual([-12])
    expect(args['failOffsetX']).toEqual([10])
    expect(args['hitSlop']).toEqual([{ left: -24 }])
  })

  it('reveals the actions on a swipe to the left, runs one and closes', () => {
    render(wrap(swipe('a')))
    expect(screen.queryByTestId('a-delete')).toBeNull()
    drag(-150)
    expect(screen.getByText('Mark read')).toBeTruthy()
    fireEvent.click(screen.getByTestId('a-delete'))
    expect(remove).toHaveBeenCalledTimes(1)
    expect(read).not.toHaveBeenCalled()
    expect(screen.queryByTestId('a-delete')).toBeNull()
  })

  it('a short swipe falls back closed', () => {
    render(wrap(swipe('a')))
    drag(-30)
    expect(screen.queryByTestId('a-delete')).toBeNull()
  })

  it('a press on an open row closes it and nothing else', () => {
    render(wrap(swipe('a')))
    drag(-150)
    fireEvent.click(screen.getByTestId('a-close'))
    expect(screen.queryByTestId('a-delete')).toBeNull()
  })

  it('opening a row closes the one that was open', () => {
    render(wrap(React.createElement(React.Fragment, null, swipe('a'), swipe('b'))))
    const [first, second] = detectedGestures.slice(-2)
    if (first === undefined || second === undefined) throw new Error('two rows expected')
    drag(-150, first)
    expect(screen.getByTestId('a-delete')).toBeTruthy()
    drag(-150, second)
    expect(screen.queryByTestId('a-delete')).toBeNull()
    expect(screen.getByTestId('b-delete')).toBeTruthy()
  })

  it('closes when it stops being enabled', () => {
    const view = render(wrap(swipe('a')))
    drag(-150)
    view.rerender(wrap(swipe('a', false)))
    expect(screen.queryByTestId('a-delete')).toBeNull()
    expect(latest().__args['enabled']).toEqual([false])
  })

  it('a closed row animates nothing when it mounts, nor when a choice starts and ends', () => {
    const view = render(wrap(swipe('a', false)))
    view.rerender(wrap(swipe('a')))
    view.rerender(wrap(swipe('a', false)))
    expect(timing).not.toHaveBeenCalled()
  })

  it('stays closed when it is enabled again', () => {
    const view = render(wrap(swipe('a')))
    drag(-150)
    timing.mockClear()
    view.rerender(wrap(swipe('a', false)))
    expect(timing.mock.calls).toEqual([[0]])
    view.rerender(wrap(swipe('a')))
    expect(screen.queryByTestId('a-close')).toBeNull()
    expect(screen.queryByTestId('a-delete')).toBeNull()
  })

  it('an open row is closed for another item when its key is the item', () => {
    const view = render(wrap(swipe('a')))
    drag(-150)
    view.rerender(wrap(swipe('b')))
    expect(screen.queryByTestId('b-delete')).toBeNull()
    expect(screen.queryByTestId('b-close')).toBeNull()
  })

  it('does not swipe in a wide web window', () => {
    setTestPlatform('web')
    setTestViewport({ width: 1440, height: 900 })
    render(wrap(swipe('a')))
    expect(latest().__args['enabled']).toEqual([false])
  })
})

describe('DataListRow swipeActions', () => {
  const row = (props: Partial<DataListRowProps> = {}) => render(wrap(React.createElement(DataListRow, { title: 'Doorbell', testID: 'row', swipeActions: actions, ...props })))

  it('is swiped on a phone, with no menu of its own making', () => {
    row()
    expect(latest().__args['enabled']).toEqual([true])
    expect(screen.queryByTestId('row-menu')).toBeNull()
  })

  it('offers them to a screen reader on the row itself, not while choosing', () => {
    row()
    const props = given.find((g) => g.props.testID === 'row')?.props
    expect(props?.accessibilityActions?.map((a) => a.label)).toEqual(['Mark read', 'Delete'])
    props?.onAccessibilityAction?.({ nativeEvent: { actionName: 'read' } })
    expect(read).toHaveBeenCalledTimes(1)
    cleanup()
    given.length = 0
    row({ selection: { shown: true, checked: false, onToggle: () => undefined } })
    expect(given.find((g) => g.props.testID === 'row')?.props.accessibilityActions).toBeUndefined()
  })

  it('in a wide web window a row without a menu offers them in one', () => {
    setTestPlatform('web')
    setTestViewport({ width: 1440, height: 900 })
    row()
    expect(screen.getByTestId('row-menu')).toBeTruthy()
  })

  it('is not swiped while the list is choosing', () => {
    row({ selection: { shown: true, checked: false, onToggle: () => undefined } })
    expect(latest().__args['enabled']).toEqual([false])
  })

  it('a row without them has no gesture at all', () => {
    render(wrap(React.createElement(DataListRow, { title: 'Doorbell' })))
    expect(detectedGestures).toHaveLength(0)
  })
})
