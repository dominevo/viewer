/**
 * @vitest-environment jsdom
 *
 * A preview cell shows the device's name (or the cell's label), state and, when wide, its value; its control
 * buttons are drawn but inert, and a tap anywhere on the cell selects it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import type { DeviceTile } from '@dominevo/types/client'
import { GridPreview } from '../GridPreview.js'
import type { GridPresetDraft } from '../grid-preset-types.js'
import { tileOf } from '../fixtures/fixture-tiles.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

const DRAFT: GridPresetDraft = {
  name: 'Living room',
  title: '',
  family: 'large',
  density: 'extended',
  cells: [
    { slot: 0, span: 2, deviceId: 101, label: 'Kitchen light' },
    { slot: 2, span: 1, deviceId: 103 },
  ],
}

const TILES: ReadonlyMap<number, DeviceTile> = new Map([
  [101, tileOf(101, 'Kitchen', { value: '70%', secondary: [{ type: 'level', value: 70, step: 10 }] })],
  [103, tileOf(103, 'Living room blind', { value: '20%', secondary: [{ type: 'position', value: 20, canStop: true }] })],
])

function mount(onSelect = vi.fn(), onAdd = vi.fn(), draft: GridPresetDraft = DRAFT): { onSelect: typeof onSelect; onAdd: typeof onAdd } {
  render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(GridPreview, { draft, tiles: TILES, tilesState: 'answered', selected: null, onSelect, onAdd }),
    ),
  )
  return { onSelect, onAdd }
}

afterEach(cleanup)

describe('GridPreview title', () => {
  it('is drawn over a Large grid, not over a Medium one, and not when there is none', () => {
    mount(vi.fn(), vi.fn(), { ...DRAFT, title: 'Ground floor' })
    expect(screen.getByTestId('grid-preview-title').textContent).toBe('Ground floor')
    cleanup()
    mount(vi.fn(), vi.fn(), { ...DRAFT, title: 'Ground floor', family: 'medium', cells: [] })
    expect(screen.queryByTestId('grid-preview-title')).toBeNull()
    cleanup()
    mount()
    expect(screen.queryByTestId('grid-preview-title')).toBeNull()
  })
})

describe('GridPreview cells', () => {
  it('shows the label over the device name, the state, and the value of a wide cell only', () => {
    mount()
    const wide = screen.getByTestId('grid-cell-0').textContent ?? ''
    expect(wide).toContain('Kitchen light')
    expect(wide).toContain('On')
    expect(screen.getByTestId('grid-cell-value-0').textContent).toBe('70%')
    expect(screen.getByTestId('grid-cell-2').textContent).toContain('Living room blind')
    expect(screen.queryByTestId('grid-cell-value-2')).toBeNull()
  })

  it('draws the buttons of each device kind and keeps them inert', () => {
    mount()
    expect(screen.getByTestId('grid-cell-controls-0').children).toHaveLength(2)
    expect(screen.getByTestId('grid-cell-controls-2').children).toHaveLength(3)
    for (const slot of [0, 2]) {
      expect(screen.getByTestId(`grid-cell-controls-${slot}`).querySelectorAll('button, a, [role="button"], [tabindex]')).toHaveLength(0)
    }
  })

  it('selects the cell when a drawn button is tapped, and adds nothing', () => {
    const { onSelect, onAdd } = mount()
    fireEvent.click(screen.getByTestId('grid-cell-controls-2').children[0] as Element)
    expect(onSelect).toHaveBeenCalledWith(2)
    expect(onAdd).not.toHaveBeenCalled()
  })

  it('asks for a device when an empty slot is tapped', () => {
    const { onSelect, onAdd } = mount()
    fireEvent.click(screen.getByTestId('grid-slot-3'))
    expect(onAdd).toHaveBeenCalledWith(3)
    expect(onSelect).not.toHaveBeenCalled()
  })
})
