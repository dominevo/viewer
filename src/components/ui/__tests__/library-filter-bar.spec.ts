/**
 * @vitest-environment jsdom
 *
 * The Library's ONE filter bar and the review pages' `⋯` menu, MOUNTED.
 *
 * Pinned: a chip states its answer ("Cameras 2"), Reset exists only while
 * something is narrowed, every chip opens the same checkbox list (a sheet on a
 * compact window, a card on the control otherwise; the eye the same),
 * a single-pick list closes on its pick, and the overflow menu draws every
 * item with its LABEL and refuses a disabled one.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'

import { mountScreen } from '../../../testing/mount.js'
import { deliverLayoutTo } from '../../../testing/layout-control.js'
import { setTestViewport } from '../../../testing/viewport-control.js'
import i18n from '../../../app/i18n.js'
import { LibraryFilterBar, type LibraryFilterDef } from '../LibraryFilterBar.js'
import { useHeaderOverflowMenu, type OverflowMenuItem } from '../HeaderOverflowMenu.js'
import { FilterChip } from '../FilterChip.js'
import { GLASS_ACCENT_ALPHA } from '../GlassActionBar.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { accentInk, GLASS_BAR, SPACING, withAlpha } from '../../../theme/tokens.js'
import { ScreenHeader } from '../../ScreenHeader.js'
import { CheckSquare, Plus, RefreshCw } from '../../../lib/icons.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

function byText(container: HTMLElement, text: string): HTMLElement | undefined {
  const node = [...container.querySelectorAll('*')].find(
    (el) => el.textContent === text && el.children.length === 0,
  )
  return node instanceof HTMLElement ? node : undefined
}

function pressText(text: string): void {
  const node = byText(document.body, text)
  expect(node, `nothing reads "${text}"`).toBeDefined()
  const button = node?.closest('[role="button"],[role="menuitem"],[role="checkbox"],[role="switch"]') ?? node
  if (button) fireEvent.click(button)
}

function cameras(count: number, onToggle: (key: string) => void, closeOnPick = false): LibraryFilterDef {
  return {
    id: 'cameras',
    label: 'Cameras',
    count,
    sections: [
      {
        title: 'Cameras',
        options: [
          { key: '1', label: 'MARK-front-door' },
          { key: '2', label: 'MARK-Garden' },
        ],
        selected: count > 0 ? ['1', '2'].slice(0, count) : [],
        onToggle,
        closeOnPick,
      },
    ],
  }
}

describe('LibraryFilterBar', () => {
  it('a facet reads its question alone, and Reset is absent, while nothing is narrowed', () => {
    const { container } = mountScreen(
      React.createElement(LibraryFilterBar, { filters: [cameras(0, vi.fn())], onReset: vi.fn() }),
    )
    expect(byText(container, 'Cameras')).toBeDefined()
    expect(byText(container, i18n.t('common.reset'))).toBeUndefined()
  })

  it('a narrowed facet states its count, and Reset clears it', () => {
    const onReset = vi.fn()
    const { container } = mountScreen(
      React.createElement(LibraryFilterBar, { filters: [cameras(2, vi.fn())], onReset }),
    )
    expect(byText(container, 'Cameras 2')).toBeDefined()
    pressText(i18n.t('common.reset'))
    expect(onReset).toHaveBeenCalledTimes(1)
  })

  it('a facet whose default is a selection states its count but offers no Reset', () => {
    const facet: LibraryFilterDef = { ...cameras(2, vi.fn()), active: false }
    const { container } = mountScreen(React.createElement(LibraryFilterBar, { filters: [facet], onReset: vi.fn() }))
    expect(byText(container, 'Cameras 2')).toBeDefined()
    expect(byText(container, i18n.t('common.reset'))).toBeUndefined()
  })

  it('a chip opens the shared checkbox list and a pick reaches the page', async () => {
    const onToggle = vi.fn()
    mountScreen(React.createElement(LibraryFilterBar, { filters: [cameras(0, onToggle)], onReset: vi.fn() }))
    pressText('Cameras')
    await waitFor(() => expect(byText(document.body, 'MARK-Garden')).toBeDefined())
    pressText('MARK-Garden')
    expect(onToggle).toHaveBeenCalledWith('2')
  })

  it('a destination list closes on its pick', async () => {
    const onToggle = vi.fn()
    mountScreen(React.createElement(LibraryFilterBar, { filters: [cameras(0, onToggle, true)], onReset: vi.fn() }))
    pressText('Cameras')
    await waitFor(() => expect(byText(document.body, 'MARK-front-door')).toBeDefined())
    pressText('MARK-front-door')
    expect(onToggle).toHaveBeenCalledWith('1')
    await waitFor(() => expect(byText(document.body, 'MARK-front-door')).toBeUndefined())
  })
})

describe('LibraryFilterBar — the one header row (2026-10-21)', () => {
  const display = {
    id: 'display',
    icon: Plus,
    label: 'MARK-Display · Newest',
    testID: 'bar-display',
    sections: [{ title: 'MARK-Sort by', options: [{ key: 'time', label: 'MARK-By time' }], selected: ['time'], onToggle: vi.fn() }],
  }
  const more: readonly OverflowMenuItem[] = [{ id: 'select', icon: CheckSquare, label: 'MARK-Select', onPress: vi.fn() }]

  function mountBar(width: number) {
    setTestViewport({ width, height: 844 })
    return mountScreen(
      React.createElement(LibraryFilterBar, {
        filters: [cameras(0, vi.fn())],
        onReset: vi.fn(),
        tools: [display],
        more,
        moreTestID: 'bar-more',
        summary: 'MARK-14 faces',
        summaryTestID: 'bar-summary',
        testID: 'bar',
      }),
    )
  }

  it('the order lives in a tool (the eye) whose menu holds the lists, never a row of its own', async () => {
    const { getByTestId, container } = mountBar(390)
    // The current order is the icon's accessible name, not a visible chip.
    expect(byText(container, 'MARK-Display · Newest')).toBeUndefined()
    expect(getByTestId('bar-display').getAttribute('aria-label')).toBe('MARK-Display · Newest')
    fireEvent.click(getByTestId('bar-display'))
    await waitFor(() => expect(byText(document.body, 'MARK-By time')).toBeDefined())
  })

  it('offers the `⋯` menu at the row end, with the count under it', async () => {
    const { getByTestId } = mountBar(390)
    expect(getByTestId('bar-summary').textContent).toBe('MARK-14 faces')
    fireEvent.click(getByTestId('bar-more'))
    await waitFor(() => expect(byText(document.body, 'MARK-Select')).toBeDefined())
  })

  it('draws a tool as an icon at the row end: a plain one fires, a menu one opens its body', async () => {
    const onShare = vi.fn()
    const { getByTestId, container } = mountScreen(
      React.createElement(LibraryFilterBar, {
        filters: [cameras(0, vi.fn())],
        onReset: vi.fn(),
        tools: [
          { id: 'display', icon: Plus, label: 'MARK-Display', render: () => React.createElement('span', null, 'MARK-Display body'), testID: 'bar-display' },
          { id: 'share', icon: Plus, label: 'MARK-Share', onPress: onShare, testID: 'bar-share' },
        ],
      }),
    )
    // An icon with an accessible name — never a chip among the facets.
    expect(byText(container, 'MARK-Display')).toBeUndefined()
    expect(getByTestId('bar-share').getAttribute('aria-label')).toBe('MARK-Share')
    fireEvent.click(getByTestId('bar-share'))
    expect(onShare).toHaveBeenCalledTimes(1)
    fireEvent.click(getByTestId('bar-display'))
    await waitFor(() => expect(byText(document.body, 'MARK-Display body')).toBeDefined())
  })

})

describe('LibraryFilterBar — every control opens by window size (planning#1093, planning#1632)', () => {
  const done = (): Element | null =>
    document.body.querySelector(`[role="button"][aria-label="${i18n.t('v2.selector.done')}"]`)
  const tool = {
    id: 'display',
    icon: Plus,
    label: 'MARK-Display',
    testID: 'bar-display',
    sections: [{ title: 'MARK-Sort by', options: [{ key: 'time', label: 'MARK-By time' }], selected: ['time'], onToggle: vi.fn() }],
  }

  it('on a compact window a facet is a sheet: its Done closes it', async () => {
    setTestViewport({ width: 390, height: 844 })
    mountScreen(React.createElement(LibraryFilterBar, { filters: [cameras(0, vi.fn())], onReset: vi.fn() }))
    pressText('Cameras')
    await waitFor(() => expect(byText(document.body, 'MARK-Garden')).toBeDefined())
    const button = done()
    expect(button).not.toBeNull()
    if (button) fireEvent.click(button)
    await waitFor(() => expect(byText(document.body, 'MARK-Garden')).toBeUndefined())
  })

  it('on a regular window a facet is the card on its chip: no Done', async () => {
    setTestViewport({ width: 1440, height: 900 })
    mountScreen(React.createElement(LibraryFilterBar, { filters: [cameras(0, vi.fn())], onReset: vi.fn() }))
    pressText('Cameras')
    await waitFor(() => expect(byText(document.body, 'MARK-Garden')).toBeDefined())
    expect(done()).toBeNull()
  })

  it.each([
    ['a sheet on a compact window', { width: 390, height: 844 }, true],
    ['the card on its button on a wide one', { width: 1440, height: 900 }, false],
  ])('a tool (the eye) is %s', async (_name, viewport, isSheet) => {
    setTestViewport(viewport)
    const { getByTestId } = mountScreen(
      React.createElement(LibraryFilterBar, { filters: [cameras(0, vi.fn())], onReset: vi.fn(), tools: [tool] }),
    )
    fireEvent.click(getByTestId('bar-display'))
    await waitFor(() => expect(byText(document.body, 'MARK-By time')).toBeDefined())
    expect(done() !== null).toBe(isSheet)
  })

  it('a long facet is searched with the shared matcher, and the search is forgotten on close', async () => {
    setTestViewport({ width: 1440, height: 900 })
    const facet: LibraryFilterDef = {
      id: 'cameras',
      label: 'Cameras',
      count: 0,
      sections: [
        {
          title: 'Cameras',
          options: Array.from({ length: 8 }, (_, i) => ({ key: String(i), label: `MARK-Caméra ${String(i)}` })),
          selected: [],
          onToggle: vi.fn(),
        },
      ],
    }
    mountScreen(React.createElement(LibraryFilterBar, { filters: [facet], onReset: vi.fn() }))
    pressText('Cameras')
    await waitFor(() => expect(byText(document.body, 'MARK-Caméra 1')).toBeDefined())
    const box = document.body.querySelector('input')
    expect(box).not.toBeNull()
    if (box) fireEvent.change(box, { target: { value: 'camera 3' } })
    await waitFor(() => expect(byText(document.body, 'MARK-Caméra 1')).toBeUndefined())
    expect(byText(document.body, 'MARK-Caméra 3')).toBeDefined()
    // Typing is not narrowing: no Reset for it.
    expect(byText(document.body, i18n.t('common.reset'))).toBeUndefined()
  })
})

function HeaderWithOverflow({ items }: { readonly items: readonly OverflowMenuItem[] }): React.JSX.Element {
  const overflow = useHeaderOverflowMenu(items, 'test-overflow')
  return React.createElement(
    React.Fragment,
    null,
    React.createElement(ScreenHeader, { actions: [overflow.action] }),
    overflow.menu,
  )
}

describe('HeaderOverflowMenu', () => {
  it('draws every item with its label, and a disabled one does nothing', async () => {
    const onSelect = vi.fn()
    const onRecompute = vi.fn()
    const { getByTestId } = mountScreen(
      React.createElement(HeaderWithOverflow, {
        items: [
          { id: 'select', icon: CheckSquare, label: 'MARK-Select', onPress: onSelect },
          { id: 'recompute', icon: RefreshCw, label: 'MARK-Recompute', onPress: onRecompute, disabled: true },
        ],
      }),
    )
    fireEvent.click(getByTestId('test-overflow'))
    await waitFor(() => expect(byText(document.body, 'MARK-Select')).toBeDefined())
    expect(byText(document.body, 'MARK-Recompute')).toBeDefined()
    pressText('MARK-Recompute')
    expect(onRecompute).not.toHaveBeenCalled()
    pressText('MARK-Select')
    expect(onSelect).toHaveBeenCalledTimes(1)
  })
})

// The timeline's "go to" without the time (operator, 2026-10-23, planning#965): a
// calendar chip that opens the kit `DateTimePicker` (`mode="date"`); its one
// button applies and closes.
describe('LibraryFilterBar — the date chip', () => {
  const NOW = new Date(2026, 9, 23, 16, 20).getTime()
  const today = new Date(2026, 9, 23).getTime()
  const pickerOpen = (): boolean => document.querySelector('[data-testid="library-date-picker"]') !== null
  const dayPills = (): HTMLElement[] =>
    [...document.querySelectorAll<HTMLElement>('[data-testid="library-date-picker"] [role="radio"]')]
  const commit = (): HTMLElement | null => document.querySelector('[data-testid="datetime-commit"]')

  it('reads Today, opens the picker and commits a day as its local midnight, then closes', async () => {
    const onPick = vi.fn()
    mountScreen(
      React.createElement(LibraryFilterBar, { date: { dayMs: today, nowMs: NOW, onPick }, filters: [], onReset: vi.fn() }),
    )
    pressText(i18n.t('v2.calendar.today'))
    await waitFor(() => expect(pickerOpen()).toBe(true))
    // A day of the shown month, by its number — the 20th.
    const cell = dayPills().find((el) => el.textContent?.endsWith('20') === true)
    expect(cell).toBeDefined()
    if (cell) fireEvent.click(cell)
    // Nothing is applied until the one button.
    expect(onPick).not.toHaveBeenCalled()
    const go = commit()
    expect(go).not.toBeNull()
    if (go) fireEvent.click(go)
    expect(onPick).toHaveBeenCalledWith(new Date(2026, 9, 20).getTime())
    await waitFor(() => expect(pickerOpen()).toBe(false))
  })

  it('a future day is not offered', async () => {
    mountScreen(
      React.createElement(LibraryFilterBar, { date: { dayMs: today, nowMs: NOW, onPick: vi.fn() }, filters: [], onReset: vi.fn() }),
    )
    pressText(i18n.t('v2.calendar.today'))
    await waitFor(() => expect(pickerOpen()).toBe(true))
    // The 28th of the current month is after "today" (the 23rd).
    expect(dayPills().some((el) => el.textContent?.endsWith('28') === true && el.getAttribute('aria-label')?.includes('october') === true)).toBe(false)
    expect(dayPills().some((el) => el.textContent?.endsWith('23') === true)).toBe(true)
  })

  it('as navigation (Events, Media): no "All dates", and a past day is not a narrowing', async () => {
    mountScreen(
      React.createElement(LibraryFilterBar, {
        date: { dayMs: new Date(2026, 9, 20).getTime(), nowMs: NOW, onPick: vi.fn() },
        filters: [],
        onReset: vi.fn(),
      }),
    )
    expect(byText(document.body, i18n.t('common.reset'))).toBeUndefined()
    const chip = byText(document.body, i18n.t('v2.calendar.yesterday'))
    expect(chip).toBeUndefined()
  })

  it('as a filter (People, Plates): "All dates" in the picker, a picked day offers Reset', async () => {
    const onPick = vi.fn()
    mountScreen(
      React.createElement(LibraryFilterBar, { date: { dayMs: null, nowMs: NOW, onPick, allowAll: true }, filters: [], onReset: vi.fn() }),
    )
    expect(byText(document.body, i18n.t('common.reset'))).toBeUndefined()
    pressText(i18n.t('v2.library.allDates'))
    await waitFor(() => expect(pickerOpen()).toBe(true))
    expect(document.querySelector('[data-testid="datetime-all-dates"]')).not.toBeNull()
    const go = commit()
    if (go) fireEvent.click(go)
    expect(onPick).toHaveBeenCalledWith(null)
    cleanup()
    mountScreen(
      React.createElement(LibraryFilterBar, { date: { dayMs: today, nowMs: NOW, onPick, allowAll: true }, filters: [], onReset: vi.fn() }),
    )
    await waitFor(() => expect(byText(document.body, i18n.t('common.reset'))).toBeDefined())
  })
})

describe('LibraryFilterBar — the chips are the glass of the group beside them (planning#1632)', () => {
  const chip = (label: string): HTMLElement => {
    const button = byText(document.body, label)?.closest('[role="button"]')
    if (!(button instanceof HTMLElement)) throw new Error(`no chip reads "${label}"`)
    return button
  }
  const inkOf = (label: string): string => (byText(document.body, label) as HTMLElement).style.color
  /** The colour as the stylesheet spells it. */
  const css = (color: string): string => {
    const probe = document.createElement('i')
    probe.style.color = color
    return probe.style.color
  }

  it('every chip is as tall as the bar and throws no shadow for the scroller to cut', () => {
    mountScreen(React.createElement(LibraryFilterBar, { filters: [{ ...cameras(0, vi.fn()), id: 'off', label: 'Kinds' }, cameras(2, vi.fn())], onReset: vi.fn() }))
    for (const label of ['Kinds', 'Cameras 2', i18n.t('common.reset')]) {
      expect(getComputedStyle(chip(label)).height).toBe(`${String(GLASS_BAR.height)}px`)
      for (let el: HTMLElement | null = chip(label); el !== null; el = el.parentElement) expect(el.style.boxShadow).toBe('')
    }
  })

  it('an active chip wears the wash and the ink of a lit segment, never a solid disc', () => {
    let ink = ''
    let colors: ReturnType<typeof useTheme>['colors'] | null = null
    function Probe(): null {
      const theme = useTheme()
      ink = accentInk(theme.mode)
      colors = theme.colors
      return null
    }
    mountScreen(
      React.createElement(React.Fragment, null, React.createElement(Probe), React.createElement(LibraryFilterBar, { filters: [{ ...cameras(0, vi.fn()), id: 'off', label: 'Kinds' }, cameras(2, vi.fn())], onReset: vi.fn() })),
    )
    const palette = colors as ReturnType<typeof useTheme>['colors'] | null
    if (palette === null) throw new Error('no theme')
    expect(inkOf('Cameras 2')).toBe(css(ink))
    expect(inkOf('Kinds')).toBe(css(palette.foreground))
    const wash = (label: string): Element | null => chip(label).querySelector('[data-testid="chip-wash"]')
    expect(wash('Kinds')).toBeNull()
    expect((wash('Cameras 2') as HTMLElement).style.backgroundColor).toBe(css(withAlpha(palette.primary, GLASS_ACCENT_ALPHA)))
  })

  it('the chip of every other screen keeps its flat look', () => {
    mountScreen(React.createElement(FilterChip, { label: 'Kinds', active: true, onPress: vi.fn() }))
    expect(chip('Kinds').querySelector('[data-testid="chip-wash"]')).toBeNull()
    expect(getComputedStyle(chip('Kinds')).height).not.toBe(`${String(GLASS_BAR.height)}px`)
  })
})

describe('LibraryFilterBar — the chips that do not fit (planning#1632)', () => {
  /** The chip scroller, laid out with `content` points of chips in a 300 pt box. */
  function mountRow(content: number): HTMLElement {
    mountScreen(React.createElement(LibraryFilterBar, { filters: [cameras(0, vi.fn())], onReset: vi.fn(), summary: 'MARK-14 faces', testID: 'bar' }))
    const scroller = document.querySelector('[data-testid="bar"]')?.firstElementChild?.firstElementChild?.firstElementChild
    if (!(scroller instanceof HTMLElement) || scroller.firstElementChild === null) throw new Error('no chip scroller')
    deliverLayoutTo(scroller, { width: 300, height: 48 })
    deliverLayoutTo(scroller.firstElementChild, { width: content, height: 48 })
    return scroller
  }
  const fades = (): string[] => ['start', 'end'].filter((side) => document.querySelector(`[data-testid="chips-fade-${side}"]`) !== null)

  it('fade at the edge that hides one, and at that edge only', async () => {
    const scroller = mountRow(500)
    expect(fades()).toEqual(['end'])
    scroller.scrollLeft = 100
    fireEvent.scroll(scroller)
    await waitFor(() => expect(fades()).toEqual(['start', 'end']))
    scroller.scrollLeft = 200
    fireEvent.scroll(scroller)
    await waitFor(() => expect(fades()).toEqual(['start']))
  })

  it('no fade over a row that fits, its end blank included', () => {
    mountRow(300 + SPACING.md)
    expect(fades()).toEqual([])
  })

  it('the count keeps the normal gap under them', () => {
    mountRow(300)
    expect(getComputedStyle(document.querySelector('[data-testid="bar"]') as Element).gap).toBe(`${String(SPACING.md)}px`)
  })
})
