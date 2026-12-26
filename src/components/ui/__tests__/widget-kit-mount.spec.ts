/**
 * @vitest-environment jsdom
 *
 * The kit pieces the widget designer introduced, in the tree: the Save / Discard bar, the text field's error state and
 * the palette-role swatches.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import { PaletteRoleSwatches } from '../PaletteRoleSwatches.js'
import { SaveDiscardBar } from '../SaveDiscardBar.js'
import { TextField } from '../TextField.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

const inTheme = (node: React.ReactElement) => render(React.createElement(ThemeProvider, null, node))

afterEach(cleanup)

describe('SaveDiscardBar', () => {
  it('saves and discards once each, and both are off while nothing changed', () => {
    const onSave = vi.fn()
    const onDiscard = vi.fn()
    inTheme(React.createElement(SaveDiscardBar, { onSave, onDiscard, testID: 'bar' }))
    fireEvent.click(screen.getByTestId('bar-save'))
    fireEvent.click(screen.getByTestId('bar-discard'))
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onDiscard).toHaveBeenCalledTimes(1)
    cleanup()
    const idle = vi.fn()
    inTheme(React.createElement(SaveDiscardBar, { onSave: idle, onDiscard: idle, dirty: false, testID: 'bar' }))
    fireEvent.click(screen.getByTestId('bar-save'))
    expect(idle).not.toHaveBeenCalled()
  })

  it('shows its message', () => {
    inTheme(React.createElement(SaveDiscardBar, { onSave: vi.fn(), onDiscard: vi.fn(), message: '2 changes' }))
    expect(screen.getByText('2 changes')).toBeTruthy()
  })
})

describe('TextField', () => {
  it('reports typing and says what is wrong under the field', () => {
    const onChangeText = vi.fn()
    inTheme(React.createElement(TextField, { label: 'Name', value: '', onChangeText, error: 'Give it a name.', testID: 'name' }))
    fireEvent.change(screen.getByTestId('name'), { target: { value: 'Tank' } })
    expect(onChangeText).toHaveBeenCalledWith('Tank')
    expect(screen.getByRole('alert').textContent).toBe('Give it a name.')
  })

  // In a card with no height of its own (a sheet) a zero flex basis gives the field no height at all on a phone: the native
  // layout engine then draws the next control over it. A browser hides that, so the rule is pinned on the style.
  it('keeps its own height: the root never takes a zero flex basis', () => {
    inTheme(React.createElement(TextField, { label: 'Name', value: '', onChangeText: vi.fn(), testID: 'name' }))
    const root = screen.getByTestId('name').parentElement?.parentElement
    expect(root).toBeTruthy()
    const { flexBasis, flexGrow } = getComputedStyle(root ?? document.body)
    expect([flexBasis, flexGrow]).toEqual(['auto', '0'])
  })

  it('draws no alert without an error', () => {
    inTheme(React.createElement(TextField, { label: 'Name', value: '', onChangeText: vi.fn() }))
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('PaletteRoleSwatches', () => {
  const choices = [
    { id: 'accent', role: 'primary', label: 'Accent' },
    { id: 'warn', role: 'warning', label: 'Warning' },
  ] as const

  it('offers one button per role and reports a pick', () => {
    const onChange = vi.fn()
    inTheme(React.createElement(PaletteRoleSwatches, { choices, value: 'accent', onChange, testID: 'sw' }))
    expect(screen.getAllByRole('button')).toHaveLength(2)
    fireEvent.click(screen.getByLabelText('Warning'))
    expect(onChange).toHaveBeenCalledWith('warn')
  })
})
