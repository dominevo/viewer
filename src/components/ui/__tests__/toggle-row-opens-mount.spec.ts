/**
 * @vitest-environment jsdom
 *
 * A row with a switch that also opens something: two controls, neither inside the other.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import { ToggleRow } from '../ToggleRow.js'

afterEach(cleanup)

function row(over: Partial<React.ComponentProps<typeof ToggleRow>> = {}) {
  const onPress = vi.fn()
  const onValueChange = vi.fn()
  render(React.createElement(ThemeProvider, null, React.createElement(ToggleRow, { label: 'Person', value: true, onValueChange, onPress, testID: 'open', switchTestID: 'switch', ...over })))
  return { onPress, onValueChange }
}

describe('ToggleRow with onPress', () => {
  it('opens from the text and never flips; the switch flips and never opens', () => {
    const { onPress, onValueChange } = row()
    fireEvent.click(screen.getByText('Person'))
    expect(onPress).toHaveBeenCalledTimes(1)
    expect(onValueChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('switch'))
    expect(onValueChange).toHaveBeenCalledWith(false)
    expect(onPress).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('open').contains(screen.getByRole('switch'))).toBe(false)
  })

  it('still opens while the switch waits', () => {
    const { onPress } = row({ disabled: true })
    fireEvent.click(screen.getByText('Person'))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('without onPress it is no button', () => {
    row({ onPress: undefined })
    expect(screen.queryByRole('button')).toBeNull()
  })
})
