// @vitest-environment jsdom
/** The climate dial with plain props (planning#1696): an app gives it numbers and words, no device and no page. */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

import { emitAppState } from '../../../testing/app-state-control.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { ClimateDial, type ClimateDialProps } from '../ClimateDial.js'
import { DIAL, partOfArc, pointAt } from '../climate-dial-model.js'
import { isControlDragActive } from '../control-drag-lock.js'
import type { SliderRange } from '../slider-model.js'

/** The drawing with its colours: the stub every other spec uses keeps none. */
vi.mock('react-native-svg', () => {
  const shape = (name: string): React.ComponentType<DrawnProps> => {
    const Shape = ({ children, stroke, fill }: DrawnProps): React.ReactElement => React.createElement('span', { 'data-testid': name, 'data-stroke': stroke, 'data-fill': fill }, children)
    Shape.displayName = name
    return Shape
  }
  return { default: shape('Svg'), Path: shape('Path'), Circle: shape('Circle') }
})

interface DrawnProps {
  readonly children?: React.ReactNode
  readonly stroke?: string
  readonly fill?: string
}

afterEach(cleanup)

const RANGE = { min: 10, max: 30, step: 0.5 } as const
const SIZE = 220

function mount(over: Partial<ClimateDialProps> = {}) {
  const calls = { onPreview: vi.fn(), onCommit: vi.fn() }
  const props: ClimateDialProps = {
    label: 'Study', valueText: '20.0°', range: RANGE, current: 18, target: 20, activity: 'works', color: 'red', movable: true, testID: 'dial', ...calls, ...over,
  }
  render(React.createElement(ClimateDial, props), { wrapper: ThemeProvider })
  return { ...calls, dial: screen.getByTestId('dial') }
}

/** Where a value is on the screen. */
const place = (value: number, range: SliderRange = RANGE) => {
  const at = pointAt(partOfArc(value, range))
  return { clientX: (at.x * SIZE) / DIAL.size, clientY: (at.y * SIZE) / DIAL.size, button: 0, buttons: 1 }
}
const drag = (dial: Element, from: number, ...to: readonly number[]): void => {
  fireEvent.mouseDown(dial, place(from))
  for (const value of to) fireEvent.mouseMove(dial, place(value))
}

describe('ClimateDial', () => {
  it('the handle follows the finger, and the target is sent once at the release', () => {
    const { dial, onPreview, onCommit } = mount()
    drag(dial, 20, 22, 24)
    expect(isControlDragActive()).toBe(true)
    expect(onCommit).not.toHaveBeenCalled()
    fireEvent.mouseUp(dial, place(24))
    expect(onPreview.mock.calls).toEqual([[{ kind: 'target', target: 22 }], [{ kind: 'target', target: 24 }], [null]])
    expect(onCommit.mock.calls).toEqual([[{ kind: 'target', target: 24 }]])
    expect(isControlDragActive()).toBe(false)
  })

  it('a band moves the end that was taken, never past the other', () => {
    const { dial, onCommit } = mount({ target: null, band: { low: 18, high: 22 } })
    drag(dial, 18, 21, 25)
    fireEvent.mouseUp(dial, place(25))
    expect(onCommit.mock.calls).toEqual([[{ kind: 'band', low: 21.5, high: 22 }]])
  })

  it('a finger off the handle sends nothing and holds nothing: the page scrolls', () => {
    const { dial, onPreview, onCommit } = mount()
    drag(dial, 28, 24)
    expect(isControlDragActive()).toBe(false)
    fireEvent.mouseUp(dial, place(24))
    expect(onPreview).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('the app leaving the screen puts the old target back and sends nothing', () => {
    const { dial, onPreview, onCommit } = mount()
    drag(dial, 20, 24)
    expect(dial.getAttribute('aria-valuenow')).toBe('24')
    act(() => emitAppState('inactive'))
    fireEvent.mouseUp(dial, place(24))
    expect(dial.getAttribute('aria-valuenow')).toBe('20')
    expect(onPreview).toHaveBeenLastCalledWith(null)
    expect(onCommit).not.toHaveBeenCalled()
  })

  it.each([
    ['it cannot be moved', { movable: false }],
    ['no range is known', { range: null }],
  ])('stands still while %s', (_why, over) => {
    const { dial, onCommit } = mount(over)
    drag(dial, 20, 24)
    fireEvent.mouseUp(dial, place(24))
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('is one adjustable that moves a step without a finger', () => {
    const { dial, onCommit } = mount()
    expect(dial.getAttribute('role')).toBe('slider')
    expect(dial.getAttribute('aria-label')).toBe('Study')
    expect(dial.getAttribute('aria-valuetext')).toBe('20.0°')
    fireEvent.keyDown(dial, { key: 'ArrowUp' })
    expect(onCommit.mock.calls).toEqual([[{ kind: 'target', target: 20.5 }]])
  })

  it.each([
    [{ min: 16.5, max: 30.5, step: 1 }, 20.5, 21.5],
    [{ min: 7, max: 35, step: 2 }, 21, 23],
    [{ min: 10, max: 30, step: 0.5 }, 20, 20.5],
  ])('a finger and a step land on the same values, counted from the lowest: %o', (range, target, next) => {
    const { dial, onCommit } = mount({ range, target })
    fireEvent.keyDown(dial, { key: 'ArrowUp' })
    fireEvent.mouseDown(dial, place(target, range))
    // A little beside the value, as a finger is.
    fireEvent.mouseMove(dial, place(next + range.step * 0.2, range))
    fireEvent.mouseUp(dial, place(next + range.step * 0.2, range))
    expect(onCommit.mock.calls).toEqual([[{ kind: 'target', target: next }], [{ kind: 'target', target: next }]])
  })

  it('says it is disabled when it cannot be moved', () => {
    expect(mount({ movable: false }).dial.getAttribute('aria-disabled')).toBe('true')
  })

  it('an outline and the mark of the room show what it is drawn on: the page, or the tile that is named', () => {
    const seen = (background?: string): readonly (string | null)[] => {
      mount({ activity: 'waits', ...(background === undefined ? {} : { background }) })
      const inside = screen.getAllByTestId('Path').at(-1)?.getAttribute('data-stroke') ?? null
      const room = screen.getAllByTestId('Circle')[0]?.getAttribute('data-fill') ?? null
      cleanup()
      return [inside, room]
    }
    expect(seen('plum')).toEqual(['plum', 'plum'])
    expect(seen()).not.toContain('plum')
  })

  it('says nothing when steps beside it do the same', () => {
    const { dial } = mount({ label: null })
    expect(dial.getAttribute('role')).toBeNull()
    expect(dial.getAttribute('aria-label')).toBeNull()
  })
})
