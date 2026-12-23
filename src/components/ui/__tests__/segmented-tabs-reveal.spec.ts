/**
 * @vitest-environment jsdom
 *
 * SegmentedTabs: a scrolling strip brings the selected tab into view, on mount and when the selection changes,
 * closable or not. The layout is scripted: each tab sits 100 px after the previous one.
 */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'

import '../../../app/i18n.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { SPACING } from '../../../theme/tokens.js'
import { SegmentedTabs } from '../SegmentedTabs.js'

const OPTIONS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((label) => ({ id: label, label }))
const TAB_STEP = 100

class FakeResizeObserver {
  constructor(private readonly cb: (entries: unknown[]) => void) {}
  observe(target: Element): void {
    this.cb([{ target }])
  }
  unobserve(): void {}
  disconnect(): void {}
}

/** The left edge of the tab an element is, or holds; the strip itself starts at 0. */
function leftOf(element: Element): number {
  const tabs = element.matches('[role="tab"]') ? [element] : [...element.querySelectorAll('[role="tab"]')]
  const only = tabs.length === 1 ? tabs[0] : undefined
  const index = OPTIONS.findIndex((o) => only?.textContent === o.label)
  return index < 0 ? 0 : index * TAB_STEP
}

const scrolledTo = vi.fn<(x: number | undefined) => void>()

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(358)
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
    return leftOf(this)
  })
  Object.defineProperty(HTMLElement.prototype, 'scroll', {
    configurable: true,
    value: (to: ScrollToOptions) => scrolledTo(to.left),
  })
})

afterEach(() => {
  cleanup()
  scrolledTo.mockClear()
  Reflect.deleteProperty(HTMLElement.prototype, 'scroll')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function strip(value: string, closable: boolean): React.JSX.Element {
  return React.createElement(
    ThemeProvider,
    null,
    React.createElement(SegmentedTabs<string>, {
      options: OPTIONS,
      value,
      onChange: () => undefined,
      scrollable: true,
      ...(closable ? { onClose: () => undefined } : {}),
    }),
  )
}

describe.each([
  { name: 'plain', closable: false },
  { name: 'closable', closable: true },
])('SegmentedTabs $name scrolling strip', ({ closable }) => {
  it('shows a selected tab that starts out of sight, and follows the selection', async () => {
    const { rerender } = render(strip('Six', closable))
    await waitFor(() => expect(scrolledTo).toHaveBeenLastCalledWith(5 * TAB_STEP - SPACING.lg))
    rerender(strip('Four', closable))
    await waitFor(() => expect(scrolledTo).toHaveBeenLastCalledWith(3 * TAB_STEP - SPACING.lg))
    rerender(strip('One', closable))
    await waitFor(() => expect(scrolledTo).toHaveBeenLastCalledWith(0))
  })
})
