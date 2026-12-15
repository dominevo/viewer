/**
 * @vitest-environment jsdom
 *
 * A disabled `Row` (the share sheet's too-big app): not pressable, announced as disabled, still carries its description.
 */
import { cleanup, fireEvent, render } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import { Row } from '../Row.js'

afterEach(cleanup)

function mount(disabled: boolean, onPress: () => void) {
  return render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(Row, { testID: 'row', label: 'Media library', description: 'Too big', disabled, onPress }),
    ),
  )
}

describe('Row disabled', () => {
  it('does not fire onPress and says aria-disabled', () => {
    const onPress = vi.fn()
    const view = mount(true, onPress)
    const row = view.getByTestId('row')
    fireEvent.click(row)
    fireEvent.click(view.getByText('Media library'))
    expect(onPress).not.toHaveBeenCalled()
    expect(row.getAttribute('aria-disabled')).toBe('true')
    expect(view.getByText('Too big')).toBeTruthy()
  })
  it('an enabled row still presses', () => {
    const onPress = vi.fn()
    const view = mount(false, onPress)
    fireEvent.click(view.getByText('Media library'))
    expect(onPress).toHaveBeenCalledTimes(1)
    expect(view.getByTestId('row').getAttribute('aria-disabled')).not.toBe('true')
  })
})
