/**
 * @vitest-environment jsdom
 *
 * A `Row` that is one option of a single choice (`checked`): a radio, checked or not, with a check and no chevron.
 */
import { cleanup, fireEvent, render } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import { Row, type RowProps } from '../Row.js'

afterEach(cleanup)

function mount(props: Partial<RowProps>) {
  return render(React.createElement(ThemeProvider, null, React.createElement(Row, { testID: 'row', label: 'Automatic', ...props })))
}

describe('Row as an option', () => {
  it('is a radio that says whether it is the chosen one, and presses', () => {
    const onPress = vi.fn()
    const chosen = mount({ checked: true, onPress }).getByTestId('row')
    expect(chosen.getAttribute('role')).toBe('radio')
    expect(chosen.getAttribute('aria-checked')).toBe('true')
    expect(chosen.querySelectorAll('[data-testid="stub-Svg"]')).toHaveLength(1)
    fireEvent.click(chosen)
    expect(onPress).toHaveBeenCalledTimes(1)
    cleanup()
    const other = mount({ checked: false, onPress }).getByTestId('row')
    expect(other.getAttribute('role')).toBe('radio')
    expect(other.getAttribute('aria-checked')).toBe('false')
    expect(other.querySelectorAll('[data-testid="stub-Svg"]')).toHaveLength(0)
  })
  it('stays a radio with its checked state when it is disabled or cannot be pressed', () => {
    const disabled = mount({ checked: true, disabled: true, onPress: vi.fn() }).getByTestId('row')
    expect(disabled.getAttribute('role')).toBe('radio')
    expect(disabled.getAttribute('aria-checked')).toBe('true')
    expect(disabled.getAttribute('aria-disabled')).toBe('true')
    cleanup()
    const readOnly = mount({ checked: false }).getByTestId('row')
    expect(readOnly.getAttribute('role')).toBe('radio')
    expect(readOnly.getAttribute('aria-checked')).toBe('false')
  })
  it('shows its value before the check, whether or not it is chosen', () => {
    expect(mount({ checked: false, value: '8 W', onPress: vi.fn() }).getByTestId('row').textContent).toBe('Automatic8 W')
    cleanup()
    const chosen = mount({ checked: true, value: '8 W', onPress: vi.fn() }).getByTestId('row')
    expect(chosen.textContent).toBe('Automatic8 W')
    expect(chosen.querySelectorAll('[data-testid="stub-Svg"]')).toHaveLength(1)
  })
  it('a row that opens something stays a button with its chevron', () => {
    const row = mount({ onPress: vi.fn() }).getByTestId('row')
    expect(row.getAttribute('role')).toBe('button')
    expect(row.getAttribute('aria-checked')).toBeNull()
    expect(row.querySelectorAll('[data-testid="stub-Svg"]')).toHaveLength(1)
  })
})
