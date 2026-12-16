/**
 * @vitest-environment jsdom
 *
 * SegmentedTabs: labels beat icons. Narrow strip → no icon rendered, labels present; wide → icons drawn.
 */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'
import '../../../app/i18n.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { CONTROL } from '../../../theme/tokens.js'
import { SegmentedTabs } from '../SegmentedTabs.js'

const OPTIONS = ['Overview', 'Settings', 'Devices', 'Logs'].map((label) => ({ id: label, label, icon: 'server' }))

/** react-native-web keeps ONE observer for the whole module, so the stub only fires it and `offsetWidth` carries the width under test. */
class FakeResizeObserver {
  constructor(private readonly cb: (entries: unknown[]) => void) {}
  observe(target: Element): void {
    this.cb([{ target }])
  }
  unobserve(): void {}
  disconnect(): void {}
}
vi.stubGlobal('ResizeObserver', FakeResizeObserver)

function mountAt(width: number) {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width)
  return render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(SegmentedTabs, { options: OPTIONS, value: 'Overview', onChange: () => undefined, testID: 't' }),
    ),
  )
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('SegmentedTabs icons', () => {
  it('drops every icon on a narrow strip and keeps the labels', () => {
    const { container, getByText } = mountAt(358)
    expect(container.querySelectorAll('[data-testid="stub-Svg"]').length).toBe(0)
    for (const o of OPTIONS) expect(getByText(o.label)).toBeTruthy()
  })
  it('draws the icons when there is room', async () => {
    const { container } = mountAt(900)
    await waitFor(() => expect(container.querySelectorAll('[data-testid="stub-Svg"]').length).toBe(OPTIONS.length))
  })
})

describe('SegmentedTabs pill height', () => {
  it('every rendered pill carries the same minimum height, whatever its label or icon', async () => {
    const { container } = mountAt(900)
    await waitFor(() => expect(container.querySelectorAll('[role="tab"]').length).toBe(OPTIONS.length))
    for (const tab of container.querySelectorAll<HTMLElement>('[role="tab"]')) expect(getComputedStyle(tab).minHeight).toBe(`${CONTROL.md}px`)
  })
})
