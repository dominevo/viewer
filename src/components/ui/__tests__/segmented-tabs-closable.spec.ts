/**
 * @vitest-environment jsdom
 *
 * SegmentedTabs, host API 9: a × on every tab and a trailing "+". Pressing × closes and never
 * selects; pressing the tab selects and never closes; the labels are spoken.
 */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import '../../../app/i18n.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { SegmentedTabs } from '../SegmentedTabs.js'

const OPTIONS = [
  { id: 'unraid', label: 'unraid' },
  { id: 'nas', label: 'nas', count: 2 },
]

afterEach(cleanup)

function mount(props: Partial<React.ComponentProps<typeof SegmentedTabs<string>>>) {
  return render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(SegmentedTabs<string>, { options: OPTIONS, value: 'unraid', onChange: () => undefined, testID: 't', ...props }),
    ),
  )
}

describe('SegmentedTabs closable strip', () => {
  it('closes with × without selecting, and selects with the tab without closing', () => {
    const onClose = vi.fn()
    const onChange = vi.fn()
    mount({ onClose, onChange })
    fireEvent.click(screen.getByTestId('t-nas-close'))
    expect(onClose).toHaveBeenCalledExactlyOnceWith('nas')
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('t-nas'))
    expect(onChange).toHaveBeenCalledExactlyOnceWith('nas')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('names each × and the "+" for assistive tech, and "+" adds', () => {
    const onAdd = vi.fn()
    mount({ onClose: () => undefined, onAdd })
    expect(screen.getByLabelText('Close unraid')).toBeTruthy()
    expect(screen.getByLabelText('Close nas')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Add tab'))
    expect(onAdd).toHaveBeenCalledTimes(1)
  })

  it('draws no × and no "+" unless asked, and keeps a count in the spoken label', () => {
    mount({})
    expect(screen.queryByTestId('t-nas-close')).toBeNull()
    expect(screen.queryByTestId('t-add')).toBeNull()
    cleanup()
    mount({ onClose: () => undefined })
    expect(screen.getByTestId('t-nas').getAttribute('aria-label')).toBe('nas, 2')
  })
})
