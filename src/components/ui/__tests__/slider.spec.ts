// @vitest-environment jsdom
/** The kit's slider: the grid it snaps to, what an unknown value draws, and the keyboard. */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { deliverLayoutTo } from '../../../testing/layout-control.js'
import { fractionOf, snapValue, valueAt } from '../slider-model.js'
import { Slider } from '../Slider.js'

afterEach(() => cleanup())

describe('slider arithmetic', () => {
  it('snaps to the grid that starts at the minimum, inside the range', () => {
    expect(snapValue(20.26, { min: 16, max: 30, step: 0.5 })).toBe(20.5)
    expect(snapValue(6, { min: 1, max: 10, step: 4 })).toBe(5)
    expect(snapValue(99, { min: 0, max: 10, step: 1 })).toBe(10)
    expect(snapValue(0.30000004, { min: 0, max: 1, step: 0.1 })).toBe(0.3)
  })
  it('turns a place into a value and back, and never divides by an empty range', () => {
    const range = { min: 20, max: 60, step: 1 }
    expect(valueAt(0.5, range)).toBe(40)
    expect(valueAt(-3, range)).toBe(20)
    expect(fractionOf(30, range)).toBe(0.25)
    expect(fractionOf(5, { min: 5, max: 5, step: 1 })).toBe(0)
  })
})

describe('Slider', () => {
  const mount = (value: number | null, disabled = false) => {
    const onCommit = vi.fn()
    render(React.createElement(ThemeProvider, null, React.createElement(Slider, { label: 'Level', valueText: 'x', value, min: 0, max: 100, step: 5, onCommit, disabled, testID: 'level' })))
    return { onCommit, node: screen.getByTestId('level') }
  }

  it('moves one step per arrow key', () => {
    const { onCommit, node } = mount(60)
    fireEvent.keyDown(node, { key: 'ArrowRight' })
    expect(onCommit).toHaveBeenLastCalledWith(65)
    fireEvent.keyDown(node, { key: 'ArrowDown' })
    expect(onCommit).toHaveBeenLastCalledWith(55)
  })

  it('has no step to take from an unknown value, nor while disabled', () => {
    const unknown = mount(null)
    fireEvent.keyDown(unknown.node, { key: 'ArrowRight' })
    expect(unknown.onCommit).not.toHaveBeenCalled()
    expect(unknown.node.getAttribute('aria-valuenow')).toBeNull()
    cleanup()
    const off = mount(60, true)
    fireEvent.keyDown(off.node, { key: 'ArrowRight' })
    expect(off.onCommit).not.toHaveBeenCalled()
  })

  it('follows the finger over many moves and sends the value once, when it is let go', () => {
    const previews: (number | null)[] = []
    const onCommit = vi.fn()
    // A caller that keeps the preview draws again at every move, as the device page does.
    function Host(): React.ReactElement {
      const [shown, setShown] = React.useState<number | null>(20)
      return React.createElement(Slider, { label: 'Level', valueText: 'x', value: shown, min: 0, max: 100, step: 1, onCommit: (v: number) => onCommit(v), onPreview: (v: number | null) => { previews.push(v); setShown(v ?? 20) }, testID: 'level' })
    }
    render(React.createElement(ThemeProvider, null, React.createElement(Host)))
    const node = screen.getByTestId('level')
    act(() => deliverLayoutTo(node, { width: 220, height: 32 }))
    fireEvent.mouseDown(node, { clientX: 50, button: 0, buttons: 1 })
    for (const x of [70, 90, 110, 130]) fireEvent.mouseMove(node, { clientX: x, button: 0, buttons: 1 })
    expect(onCommit).not.toHaveBeenCalled()
    fireEvent.mouseUp(node, { clientX: 150, button: 0 })
    // Down at (50 - 10) / 200, then 100 of 200 further.
    expect(previews.slice(0, 5)).toEqual([20, 30, 40, 50, 60])
    expect(onCommit.mock.calls).toEqual([[70]])
  })
})
