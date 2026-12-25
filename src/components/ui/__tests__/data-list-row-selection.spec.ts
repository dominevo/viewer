/**
 * @vitest-environment jsdom
 *
 * `DataListRow` while a list is choosing (host API 33): the box, the press that toggles and never opens, what is not
 * offered meanwhile, the inert row without a box, and nothing changed without the prop. And the controls of a row that has
 * no press of its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Pressable, Text } from 'react-native'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import { setTestViewport } from '../../../testing/viewport-control.js'
import { DataListRow, type DataListRowProps, type DataListRowSelection } from '../DataListRow.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

const onPress = vi.fn()
const onToggle = vi.fn()
const base: DataListRowProps = {
  title: 'Controvento',
  testID: 'row',
  onPress,
  values: ['2,1 GB'],
  menu: [{ id: 'delete', label: 'Delete', onPress: () => undefined }],
  control: { kind: 'switch', value: true, label: 'On', onChange: () => undefined },
  trailing: React.createElement(Text, null, 'chevron'),
}
const row = (props: Partial<DataListRowProps> = {}) => render(React.createElement(ThemeProvider, null, React.createElement(DataListRow, { ...base, ...props })))
const selection = (over: Partial<DataListRowSelection> = {}): DataListRowSelection => ({ shown: true, checked: false, onToggle, ...over })

beforeEach(() => {
  onPress.mockClear()
  onToggle.mockClear()
  setTestViewport({ width: 390, height: 844 })
})
afterEach(cleanup)

const offered = (): readonly boolean[] => [screen.queryByTestId('row-menu') !== null, screen.queryByText('chevron') !== null, screen.queryAllByRole('switch').length > 0]

describe('DataListRow without onPress', () => {
  const retry = vi.fn()
  const button = React.createElement(Pressable, { testID: 'retry', accessibilityRole: 'button', onPress: retry }, React.createElement(Text, null, 'Retry'))

  it.each([['without', undefined], ['with', onPress]])('%s it, a button in `trailing` and the switch are not inside something disabled', (_name, press) => {
    retry.mockClear()
    row({ onPress: press, trailing: button })
    for (const control of [screen.getByTestId('retry'), screen.getAllByRole('switch')[0]]) {
      expect(control).toBeTruthy()
      expect(control?.closest('[aria-disabled="true"]')).toBeNull()
    }
    fireEvent.click(screen.getByTestId('retry'))
    expect(retry).toHaveBeenCalledTimes(1)
    expect(onPress).not.toHaveBeenCalled()
  })

  it('is still named, and is neither a button nor a stop of the keyboard', () => {
    row({ onPress: undefined, control: undefined, menu: undefined })
    const it = screen.getByTestId('row')
    expect(it.getAttribute('aria-label')).toBe('Controvento, 2,1 GB')
    expect(it.getAttribute('tabindex')).not.toBe('0')
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('DataListRow selection', () => {
  it('without the prop, and with `shown: false` alone, the row is as it was', () => {
    for (const props of [{}, { selection: selection({ shown: false }) }]) {
      row(props)
      expect(screen.queryByTestId('row-box')).toBeNull()
      expect(offered()).toEqual([true, true, true])
      fireEvent.click(screen.getByTestId('row'))
      cleanup()
    }
    expect(onPress).toHaveBeenCalledTimes(2)
    expect(onToggle).not.toHaveBeenCalled()
  })

  it('draws the box, is a checkbox, and the press toggles instead of opening', () => {
    row({ selection: selection() })
    expect(screen.getByTestId('row-box')).toBeTruthy()
    const box = screen.getByRole('checkbox')
    expect(box.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(box)
    expect(onToggle).toHaveBeenCalledTimes(1)
    expect(onPress).not.toHaveBeenCalled()
    cleanup()
    row({ selection: selection({ checked: true }) })
    expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('true')
  })

  it('does not offer the menu, the switch or the chevron while choosing, and keeps the values', () => {
    row({ selection: selection() })
    expect(offered()).toEqual([false, false, false])
    expect(screen.getByText('2,1 GB')).toBeTruthy()
  })

  it('a disabled box says so and does not toggle', () => {
    row({ selection: selection({ disabled: true, checked: true }) })
    const box = screen.getByRole('checkbox')
    expect(box.getAttribute('aria-disabled')).toBe('true')
    expect(box.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(box)
    expect(onToggle).not.toHaveBeenCalled()
  })

  it('a row that takes no part has no box and does nothing', () => {
    row({ selection: selection({ shown: false, disabled: true }) })
    expect(screen.queryByTestId('row-box')).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(offered()).toEqual([false, false, false])
    fireEvent.click(screen.getByTestId('row'))
    expect(onPress).not.toHaveBeenCalled()
    expect(onToggle).not.toHaveBeenCalled()
  })
})
