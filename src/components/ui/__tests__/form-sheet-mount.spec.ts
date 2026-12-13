/**
 * @vitest-environment jsdom
 *
 * `FormSheet` host API 6 in the tree: a `note`, a `boolean` switch and a `select`, drawn and
 * reporting through `onChange` as strings.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import '../../../app/i18n.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { FormSheet } from '../FormSheet.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(cleanup)

function sheet(over: Partial<React.ComponentProps<typeof FormSheet>> = {}) {
  const onChange = vi.fn()
  render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(FormSheet, {
        visible: true,
        title: 'Edit',
        note: 'Changes apply to every node',
        fields: [
          { id: 'hint', label: 'Hint', kind: 'note', text: 'Restart needed afterwards' },
          { id: 'on', label: 'Enabled', kind: 'boolean' },
          { id: 'mode', label: 'Mode', kind: 'select', options: [{ value: 'fast', label: 'Fast' }, { value: 'slow', label: 'Slow' }] },
        ],
        values: { on: 'false', mode: 'slow' },
        onChange,
        onSubmit: () => undefined,
        onCancel: () => undefined,
        testID: 'f',
        ...over,
      }),
    ),
  )
  return onChange
}

describe('FormSheet host API 6', () => {
  it('draws the sheet note and a note field as read-only text', () => {
    sheet()
    expect(screen.getByText('Changes apply to every node')).toBeTruthy()
    expect(screen.getByText('Restart needed afterwards')).toBeTruthy()
  })

  it('a boolean field is a switch that reports the string true / false', () => {
    const onChange = sheet()
    const box = screen.getByTestId('f-on')
    fireEvent.click(box.tagName === 'INPUT' ? box : (box.querySelector('input') ?? box))
    expect(onChange).toHaveBeenCalledWith('on', 'true')
  })

  it('a select field shows the chosen option and is not a text input', () => {
    sheet()
    expect(screen.getByText('Slow')).toBeTruthy()
    expect(screen.queryByTestId('f-mode')).toBeNull()
  })
})
