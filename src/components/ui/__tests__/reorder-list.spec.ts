// @vitest-environment jsdom
/** The kit's list a person puts in order (planning#1785): by its handle, and by a screen reader or the arrows. */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

import '../../../app/i18n.js'
import { deliverLayoutTo } from '../../../testing/layout-control.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { isControlDragActive } from '../control-drag-lock.js'
import { dropIndex, moved, shiftOf } from '../reorder-list-model.js'
import { ReorderList, type ReorderRow } from '../ReorderList.js'

afterEach(cleanup)

const ROW = 40
const press = vi.fn()
const ROWS: readonly ReorderRow[] = [
  { id: 'a', label: 'Alpha', value: 'On', onPress: press },
  { id: 'b', label: 'Beta' },
  { id: 'c', label: 'Gamma' },
]

function mount(rows: readonly ReorderRow[] = ROWS) {
  const onReorder = vi.fn()
  const view = render(React.createElement(ThemeProvider, null, React.createElement(ReorderList, { rows, onReorder, testID: 'order' })))
  for (const row of rows) {
    const node = screen.queryByTestId(`order-${row.id}`)
    if (node !== null) act(() => deliverLayoutTo(node, { width: 300, height: ROW }))
  }
  return { onReorder, view }
}
const handle = (label: string): HTMLElement => screen.getByRole('button', { name: `Reorder ${label}` })
const at = (clientY: number) => ({ clientX: 10, clientY, button: 0, buttons: 1, detail: 1 })
const drag = (node: Element, from: number, to: number): void => {
  fireEvent.mouseDown(node, at(from))
  fireEvent.mouseMove(node, at((from + to) / 2))
  fireEvent.mouseMove(node, at(to))
  fireEvent.mouseUp(node, at(to))
}

describe('the model of a list put in order', () => {
  it('drops on the place the row was carried to, and stays inside the list', () => {
    expect([dropIndex(0, 19, 40, 3), dropIndex(0, 21, 40, 3), dropIndex(0, 400, 40, 3), dropIndex(2, -400, 40, 3)]).toEqual([0, 1, 2, 0])
    expect(moved(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
  })

  it('moves the rows between the two places one row aside', () => {
    expect([0, 1, 2, 3].map((index) => shiftOf(index, 0, 2, 40))).toEqual([0, -40, -40, 0])
    expect([0, 1, 2, 3].map((index) => shiftOf(index, 3, 1, 40))).toEqual([0, 40, 40, 0])
  })
})

describe('ReorderList', () => {
  it('says the new order once, when the handle is let go', () => {
    const { onReorder } = mount()
    drag(handle('Alpha'), 20, 20 + 2 * ROW)
    expect(onReorder.mock.calls).toEqual([[['b', 'c', 'a']]])
    expect(isControlDragActive()).toBe(false)
  })

  it('says nothing for a row put back where it was', () => {
    const { onReorder } = mount()
    drag(handle('Beta'), 60, 68)
    expect(onReorder).not.toHaveBeenCalled()
  })

  it('moves by the arrows on the handle, and not past an end', () => {
    const { onReorder } = mount()
    fireEvent.keyDown(handle('Beta'), { key: 'ArrowUp' })
    fireEvent.keyDown(handle('Beta'), { key: 'ArrowDown' })
    fireEvent.keyDown(handle('Alpha'), { key: 'ArrowUp' })
    fireEvent.keyDown(handle('Gamma'), { key: 'ArrowDown' })
    expect(onReorder.mock.calls).toEqual([[['b', 'a', 'c']], [['a', 'c', 'b']]])
  })

  it('opens a row that has somewhere to go, not by its handle', () => {
    mount()
    press.mockClear()
    fireEvent.click(handle('Alpha'))
    expect(press).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Alpha, On' }))
    expect(press).toHaveBeenCalledTimes(1)
  })

  it('has no handle for one row, and draws nothing for none', () => {
    mount([{ id: 'a', label: 'Alpha' }])
    expect(screen.getByText('Alpha')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
    cleanup()
    const { view } = mount([])
    expect(view.container.textContent).toBe('')
  })
})

const lift = (node: Element, from: number, to: number): void => {
  fireEvent.mouseDown(node, at(from))
  fireEvent.mouseMove(node, at((from + to) / 2))
  fireEvent.mouseMove(node, at(to))
}
const rowOf = (id: string): HTMLElement => screen.getByTestId(`order-${id}`)
/** How far each row stands from its own place. */
const offsets = (...ids: string[]): string[] => ids.map((id) => /translateY\((-?[\d.]+)px\)/.exec(rowOf(id).style.transform)?.[1] ?? '0')

describe('a list that changes under a drag', () => {
  const withRows = (view: ReturnType<typeof mount>['view'], onReorder: () => void, ids: readonly string[]): void => {
    const rows = ids.map((id) => ROWS.find((row) => row.id === id)!)
    view.rerender(React.createElement(ThemeProvider, null, React.createElement(ReorderList, { rows, onReorder, testID: 'order' })))
  }

  it('leaves nothing shifted when the held row is removed, also when it comes back', () => {
    const { onReorder, view } = mount()
    lift(handle('Alpha'), 20, 20 + 2 * ROW)
    expect(offsets('b', 'c')).toEqual([`-${ROW}`, `-${ROW}`])
    withRows(view, onReorder, ['b', 'c'])
    expect(offsets('b', 'c')).toEqual(['0', '0'])
    expect(isControlDragActive()).toBe(false)
    withRows(view, onReorder, ['a', 'b', 'c'])
    expect(offsets('a', 'b', 'c')).toEqual(['0', '0', '0'])
    expect(onReorder).not.toHaveBeenCalled()
  })

  it('leaves nothing lifted when one row is left, also when the others come back', () => {
    const { onReorder, view } = mount()
    lift(handle('Alpha'), 20, 20 + ROW)
    withRows(view, onReorder, ['a'])
    expect(offsets('a')).toEqual(['0'])
    expect(isControlDragActive()).toBe(false)
    withRows(view, onReorder, ['a', 'b', 'c'])
    expect(offsets('a', 'b', 'c')).toEqual(['0', '0', '0'])
  })

  it('keeps the held row in hand when the rows are reordered under a still finger', () => {
    const { onReorder, view } = mount()
    const node = handle('Alpha')
    lift(node, 20, 20 + ROW)
    withRows(view, onReorder, ['b', 'a', 'c'])
    expect(offsets('a', 'b', 'c')).toEqual([`${ROW}`, '0', `-${ROW}`])
    fireEvent.mouseUp(node, at(20 + ROW))
    expect(onReorder.mock.calls).toEqual([[['b', 'c', 'a']]])
    expect(offsets('a', 'b', 'c')).toEqual(['0', '0', '0'])
  })
})
