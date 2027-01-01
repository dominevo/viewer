// @vitest-environment jsdom
/**
 * The kit's grid of tiles a person arranges (host API 40, planning#1695): a tap chooses and the tile commands nothing, a
 * held press carries, the corner stretches, the page stands still meanwhile, and the same without a drag.
 */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Pressable, Text } from 'react-native'

import '../../../app/i18n.js'
import { detectedGestures, type StubGesture } from '../../../testing/native-stubs/gesture-handler.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { isControlDragActive } from '../control-drag-lock.js'
import { EDIT_GRID_ACTIONS, stepOfAction, stepOfKey } from '../edit-grid-model.js'
import { EDIT_GRID_HOLD_MS, EditGrid, type EditGridItem, type EditGridProps } from '../EditGrid.js'

afterEach(() => {
  cleanup()
  detectedGestures.length = 0
})

const ITEMS: readonly EditGridItem[] = [
  { id: 'a', label: 'First', left: 0, top: 0, width: 100, height: 100 },
  { id: 'b', label: 'Second', left: 110, top: 0, width: 100, height: 100, resizable: false },
]
const inside = vi.fn()

function mount(over: Partial<EditGridProps> = {}) {
  const props = { onSelect: vi.fn(), onHover: vi.fn(), onDrop: vi.fn(), onResize: vi.fn(), onStep: vi.fn() }
  render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(EditGrid, {
        height: 100,
        items: ITEMS,
        selectedId: null,
        testID: 'grid',
        renderItem: (id: string) => React.createElement(Pressable, { onPress: inside, testID: `inside-${id}` }, React.createElement(Text, null, id)),
        ...props,
        ...over,
      }),
    ),
  )
  return props
}

type Handler = (event?: { translationX: number; translationY: number }) => void
const handler = (gesture: StubGesture | undefined, name: string): Handler => {
  const found = gesture?.__handlers[name]
  if (found === undefined) throw new Error(`no ${name} on the gesture`)
  return found as Handler
}
/** The gestures of the latest render, in the order they are drawn: a carry for each tile, then the corner of the chosen one. */
const latest = (count: number): readonly StubGesture[] => detectedGestures.slice(-count)

describe('EditGrid', () => {
  it('chooses a tile at a tap, and what is drawn inside takes no touch', () => {
    const { onSelect } = mount()
    fireEvent.click(screen.getByTestId('grid-b'))
    expect(onSelect).toHaveBeenCalledWith('b')
    expect(screen.getByTestId('inside-a').closest('[class*="pointerEvents"]')).not.toBeNull()
    expect(inside).not.toHaveBeenCalled()
  })

  it('carries only after a held press, holds the page still meanwhile and says where it was let go', () => {
    const { onHover, onDrop } = mount()
    const [carry] = latest(2)
    expect(carry?.__args.activateAfterLongPress).toEqual([EDIT_GRID_HOLD_MS])
    act(() => handler(carry, 'onStart')())
    expect(isControlDragActive()).toBe(true)
    act(() => handler(carry, 'onUpdate')({ translationX: 30, translationY: 12 }))
    expect(onHover).toHaveBeenLastCalledWith('a', 'move', { dx: 30, dy: 12 })
    act(() => handler(carry, 'onEnd')({ translationX: 110, translationY: 0 }))
    act(() => handler(carry, 'onFinalize')())
    expect(onDrop).toHaveBeenCalledWith('a', { dx: 110, dy: 0 })
    expect(onHover).toHaveBeenLastCalledWith('a', 'move', null)
    expect(isControlDragActive()).toBe(false)
  })

  it('a carry that is taken away drops nothing and frees the page', () => {
    const { onDrop } = mount()
    const [carry] = latest(2)
    act(() => handler(carry, 'onStart')())
    act(() => handler(carry, 'onFinalize')())
    expect(onDrop).not.toHaveBeenCalled()
    expect(isControlDragActive()).toBe(false)
  })

  it('draws a corner on the chosen tile only when it can be stretched', () => {
    mount({ selectedId: 'b' })
    expect(screen.queryByTestId('grid-b-corner')).toBeNull()
    cleanup()
    const { onResize, onHover } = mount({ selectedId: 'a' })
    expect(screen.getByTestId('grid-a-corner')).toBeTruthy()
    // Drawn in order: the carry of `a`, its corner, the carry of `b`.
    const [, corner] = latest(3)
    act(() => handler(corner, 'onStart')())
    act(() => handler(corner, 'onUpdate')({ translationX: 40, translationY: 5 }))
    expect(onHover).toHaveBeenLastCalledWith('a', 'resize', { dx: 40, dy: 5 })
    act(() => handler(corner, 'onEnd')({ translationX: 100, translationY: 0 }))
    act(() => handler(corner, 'onFinalize')())
    expect(onResize).toHaveBeenCalledWith('a', { dx: 100, dy: 0 })
    expect(isControlDragActive()).toBe(false)
  })

  it('moves and stretches by the arrows, and a tile of one size is not stretched', () => {
    const { onStep } = mount()
    fireEvent.keyDown(screen.getByTestId('grid-a'), { key: 'ArrowRight' })
    expect(onStep).toHaveBeenLastCalledWith('a', { kind: 'move', dx: 1, dy: 0 })
    fireEvent.keyDown(screen.getByTestId('grid-a'), { key: 'ArrowDown', shiftKey: true })
    expect(onStep).toHaveBeenLastCalledWith('a', { kind: 'resize', dx: 0, dy: 1 })
    onStep.mockClear()
    fireEvent.keyDown(screen.getByTestId('grid-b'), { key: 'ArrowDown', shiftKey: true })
    fireEvent.keyDown(screen.getByTestId('grid-b'), { key: 'Enter' })
    expect(onStep).not.toHaveBeenCalled()
  })

  it('draws the place a release would give', () => {
    mount({ ghost: { left: 110, top: 110, width: 100, height: 100 } })
    expect(screen.getByTestId('grid-ghost').style.top).toBe('110px')
  })
})

describe('edit-grid-model', () => {
  it('has a step for every action, each of one cell', () => {
    expect(EDIT_GRID_ACTIONS).toHaveLength(8)
    for (const action of EDIT_GRID_ACTIONS) {
      expect(stepOfAction(action.name)).toEqual({ kind: action.kind, dx: action.dx, dy: action.dy })
      expect(Math.abs(action.dx) + Math.abs(action.dy)).toBe(1)
    }
    expect(stepOfAction('activate')).toBeNull()
    expect(stepOfKey('a', false)).toBeNull()
  })
})
