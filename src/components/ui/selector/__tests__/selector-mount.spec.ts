/**
 * @vitest-environment jsdom
 *
 * The kit `Selector`, MOUNTED over the shared headless core.
 *
 * Pinned (the behaviour cases every selector renderer must hold, plus what is
 * the viewer's own): a single choice commits and closes; a tick applies at
 * once and the surface stays; a ticked value toggles off; an empty filter
 * shows All (pressed), a pick list shows Clear only once something is ticked;
 * the search box follows the shared threshold and a query with no match says
 * so; a compact window opens the sheet (title + Done), a regular one the card
 * on the chip; a one-option selector is not drawn; an unanswered source shows
 * no rows and keeps its chip.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React, { useState } from 'react'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import type { SelectorOption } from '@dominevo/ui-library/headless'

import { mountScreen } from '../../../../testing/mount.js'
import { setTestViewport } from '../../../../testing/viewport-control.js'
import i18n from '../../../../app/i18n.js'
import { Selector } from '../Selector.js'

vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const PHONE = { width: 390, height: 844 }
const DESKTOP = { width: 1440, height: 900 }

const THREE: readonly SelectorOption[] = [
  { value: 'c1', label: 'MARK-One' },
  { value: 'c2', label: 'MARK-Two' },
  { value: 'c3', label: 'MARK-Three' },
]
const EIGHT: readonly SelectorOption[] = Array.from({ length: 8 }, (_, i) => ({
  value: `v${String(i)}`,
  label: `MARK-Row ${String(i)}`,
}))

function byText(text: string): HTMLElement | undefined {
  const node = [...document.body.querySelectorAll('*')].find(
    (el) => el.textContent === text && el.children.length === 0,
  )
  return node instanceof HTMLElement ? node : undefined
}

function row(value: string): HTMLElement | null {
  return document.body.querySelector(`[data-testid="sel-option-${value}"]`)
}

function press(el: Element | null | undefined): void {
  expect(el, 'nothing to press').toBeTruthy()
  if (el) fireEvent.click(el)
}

async function openChip(label: string): Promise<void> {
  press(byText(label)?.closest('[role="button"]'))
  await waitFor(() => expect(document.body.querySelector('[data-testid^="sel-option-"]')).not.toBeNull())
}

interface MultiHarnessProps {
  readonly emptyMeans: 'all' | 'none'
  readonly initial?: readonly string[]
  readonly onChange: (value: readonly string[]) => void
  readonly options?: readonly SelectorOption[]
}

function MultiHarness({ emptyMeans, initial = [], onChange, options = THREE }: MultiHarnessProps): React.ReactElement {
  const [value, setValue] = useState<readonly string[]>(initial)
  return React.createElement(Selector, {
    kind: 'multi',
    emptyMeans,
    label: 'MARK-Facet',
    options,
    value,
    onChange: (next: readonly string[]) => {
      setValue(next)
      onChange(next)
    },
    testID: 'sel',
  })
}

describe('Selector — the shared behaviour cases', () => {
  it('a single choice commits on pick and closes', async () => {
    setTestViewport(PHONE)
    const onChange = vi.fn()
    mountScreen(
      React.createElement(Selector, {
        kind: 'single',
        label: 'MARK-Facet',
        options: THREE,
        value: 'c1',
        onChange,
        testID: 'sel',
      }),
    )
    await openChip('MARK-Facet · MARK-One')
    expect(row('c1')?.getAttribute('aria-checked')).toBe('true')
    expect(row('c2')?.getAttribute('aria-checked')).toBe('false')
    press(row('c2'))
    expect(onChange).toHaveBeenCalledWith('c2')
    await waitFor(() => expect(row('c2')).toBeNull())
  })

  it('a tick applies at once, the surface stays, and a second tick removes it', async () => {
    setTestViewport(PHONE)
    const onChange = vi.fn()
    mountScreen(React.createElement(MultiHarness, { emptyMeans: 'all', onChange }))
    await openChip('MARK-Facet')
    press(row('c1'))
    expect(onChange).toHaveBeenLastCalledWith(['c1'])
    await waitFor(() => expect(row('c1')?.getAttribute('aria-checked')).toBe('true'))
    press(row('c1'))
    expect(onChange).toHaveBeenLastCalledWith([])
    expect(row('c1')).not.toBeNull()
  })

  it('an empty filter shows All, pressed; pressing it over ticks clears them', async () => {
    setTestViewport(PHONE)
    const onChange = vi.fn()
    mountScreen(React.createElement(MultiHarness, { emptyMeans: 'all', initial: ['c1', 'c2'], onChange }))
    await openChip('MARK-Facet 2')
    expect(byText(i18n.t('v2.selector.clear'))).toBeUndefined()
    press(byText(i18n.t('v2.selector.all'))?.closest('[role="button"]'))
    expect(onChange).toHaveBeenLastCalledWith([])
  })

  it('a pick list shows no action while empty, and Clear once something is ticked', async () => {
    setTestViewport(PHONE)
    const onChange = vi.fn()
    mountScreen(React.createElement(MultiHarness, { emptyMeans: 'none', onChange }))
    await openChip('MARK-Facet')
    expect(byText(i18n.t('v2.selector.all'))).toBeUndefined()
    expect(byText(i18n.t('v2.selector.clear'))).toBeUndefined()
    press(row('c1'))
    await waitFor(() => expect(byText(i18n.t('v2.selector.clear'))).toBeDefined())
    press(byText(i18n.t('v2.selector.clear'))?.closest('[role="button"]'))
    expect(onChange).toHaveBeenLastCalledWith([])
  })
})

describe('Selector — search', () => {
  const searchBox = (): Element | null =>
    document.body.querySelector(`input[placeholder="${i18n.t('v2.selector.searchPlaceholder')}"]`)

  it('a short list has no search box', async () => {
    setTestViewport(PHONE)
    mountScreen(React.createElement(MultiHarness, { emptyMeans: 'all', onChange: vi.fn() }))
    await openChip('MARK-Facet')
    expect(searchBox()).toBeNull()
  })

  it('a long list is searched, and a query with no match says so', async () => {
    setTestViewport(PHONE)
    mountScreen(React.createElement(MultiHarness, { emptyMeans: 'all', onChange: vi.fn(), options: EIGHT }))
    await openChip('MARK-Facet')
    const box = searchBox()
    expect(box).not.toBeNull()
    if (box) fireEvent.change(box, { target: { value: 'row 3' } })
    await waitFor(() => expect(row('v2')).toBeNull())
    expect(row('v3')).not.toBeNull()
    if (box) fireEvent.change(box, { target: { value: 'zzz' } })
    await waitFor(() => expect(byText(i18n.t('v2.selector.noMatches'))).toBeDefined())
  })
})

describe('Selector — presentation by window size', () => {
  const done = (): Element | null =>
    document.body.querySelector(`[role="button"][aria-label="${i18n.t('v2.selector.done')}"]`)

  it('a compact window opens the sheet: its title and a Done button', async () => {
    setTestViewport(PHONE)
    mountScreen(React.createElement(MultiHarness, { emptyMeans: 'all', onChange: vi.fn() }))
    await openChip('MARK-Facet')
    expect(done()).not.toBeNull()
    press(done())
    await waitFor(() => expect(row('c1')).toBeNull())
  })

  it('a regular window opens the card on the chip: no Done button', async () => {
    setTestViewport(DESKTOP)
    mountScreen(React.createElement(MultiHarness, { emptyMeans: 'all', onChange: vi.fn() }))
    await openChip('MARK-Facet')
    expect(done()).toBeNull()
  })
})

describe('Selector — what is drawn', () => {
  it('a selector with one option is not rendered', () => {
    setTestViewport(PHONE)
    mountScreen(
      React.createElement(MultiHarness, { emptyMeans: 'all', onChange: vi.fn(), options: THREE.slice(0, 1) }),
    )
    expect(byText('MARK-Facet')).toBeUndefined()
  })

  it('an unanswered source keeps its chip and draws no rows', async () => {
    setTestViewport(PHONE)
    mountScreen(
      React.createElement(Selector, {
        kind: 'multi',
        emptyMeans: 'all',
        label: 'MARK-Facet',
        options: [],
        state: 'loading',
        value: [],
        onChange: vi.fn(),
        testID: 'sel',
      }),
    )
    press(byText('MARK-Facet')?.closest('[role="button"]'))
    await waitFor(() =>
      expect(document.body.querySelector(`[aria-label="${i18n.t('v2.selector.loading')}"]`)).not.toBeNull(),
    )
    expect(document.body.querySelector('[data-testid^="sel-option-"]')).toBeNull()
    expect(byText(i18n.t('v2.selector.noOptions'))).toBeUndefined()
  })

  it('draws nested options indented under their parent, one step per level, and a flat list unindented', async () => {
    setTestViewport(PHONE)
    const nested: readonly SelectorOption[] = [
      {
        value: 'z',
        label: 'MARK-Zone',
        children: [{ value: 'r', label: 'MARK-Room', children: [{ value: 's', label: 'MARK-Shelf' }] }],
      },
      { value: 'y', label: 'MARK-Yard' },
    ]
    mountScreen(
      React.createElement(Selector, {
        kind: 'single',
        label: 'MARK-Facet',
        options: nested,
        value: 'z',
        onChange: vi.fn(),
        testID: 'sel',
      }),
    )
    await openChip('MARK-Facet · MARK-Zone')
    const pad = (value: string): number => Number.parseFloat(getComputedStyle(row(value) as Element).paddingLeft)
    expect(pad('r')).toBeGreaterThan(pad('z'))
    expect(pad('s')).toBeGreaterThan(pad('r'))
    expect(pad('y')).toBe(pad('z'))
    const order = [...document.body.querySelectorAll('[data-testid^="sel-option-"]')].map((e) =>
      e.getAttribute('data-testid'),
    )
    expect(order).toEqual(['sel-option-z', 'sel-option-r', 'sel-option-s', 'sel-option-y'])
  })
})
