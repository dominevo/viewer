/**
 * @vitest-environment jsdom
 *
 * A press outside any playback-bar popover closes it, on every platform
 * (planning#1337). Native used to draw the menu as an in-bar child, which
 * cannot take a press outside its parent's bounds, so only a second tap on the
 * chip closed it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render } from '@testing-library/react'

import { ThemeProvider } from '../../../../theme/theme-provider.js'
import '../../../../app/i18n.js'
import { setTestPlatform } from '../../../../testing/platform-control.js'
import { TimelineScaleProvider } from '../TimelineScaleProvider.js'
import { PlaybackBarPopover } from '../PlaybackBarPopover.js'

afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

function mount(open: boolean, onClose: () => void): void {
  render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(
        TimelineScaleProvider,
        null,
        React.createElement(PlaybackBarPopover, {
          open,
          onClose,
          anchorRef: { current: null },
          children: () => React.createElement('span', { 'data-testid': 'row' }, 'row'),
        }),
      ),
    ),
  )
}

describe.each(['ios', 'android', 'web'] as const)('PlaybackBarPopover on %s', (os) => {
  it('draws a dismiss layer while open and a press on it closes the menu', () => {
    setTestPlatform(os)
    const onClose = vi.fn()
    mount(true, onClose)
    const layer = Array.from(document.querySelectorAll('[role="button"]')).find(
      (n) => n.getAttribute('aria-label') !== null,
    )
    expect(layer).toBeDefined()
    fireEvent.click(layer as Element)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('draws nothing while closed', () => {
    setTestPlatform(os)
    mount(false, vi.fn())
    expect(document.querySelector('[role="button"]')).toBeNull()
  })
})
