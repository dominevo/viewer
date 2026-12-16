/**
 * @vitest-environment jsdom
 *
 * The kit `Selector`'s bulk and windowed behaviour (planning#1093 S3): "Select all" over what a
 * search leaves, a group's own Select all / Clear that leaves other groups' ticks alone, and a long
 * list drawn through a window instead of one mounted row per option. Each case fails on a selector
 * without the `selectAll` / `virtualise` props.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React, { useState } from 'react'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import type { SelectorGroup } from '@dominevo/ui-library/headless'

import { mountScreen } from '../../../../testing/mount.js'
import { setTestPlatform } from '../../../../testing/platform-control.js'
import { setTestViewport } from '../../../../testing/viewport-control.js'
import i18n from '../../../../app/i18n.js'
import { Selector } from '../Selector.js'

vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

const PHONE = { width: 390, height: 844 }

function option(prefix: string, n: number): { value: string; label: string } {
  return { value: `${prefix}${String(n)}`, label: `${prefix.toUpperCase()}${String(n)}` }
}

const TWO_GROUPS: readonly SelectorGroup[] = [
  { id: 'g-a', title: 'Garden', options: [0, 1, 2].map((n) => option('a', n)) },
  { id: 'g-b', title: 'Hall', options: [0, 1, 2, 3, 4, 5, 6].map((n) => option('b', n)) },
]

function row(value: string): HTMLElement | null {
  return document.body.querySelector(`[data-testid="sel-option-${value}"]`)
}
function rows(): number {
  return document.body.querySelectorAll('[data-testid^="sel-option-"]').length
}
function press(el: Element | null): void {
  expect(el, 'nothing to press').toBeTruthy()
  if (el) fireEvent.click(el)
}
function byText(text: string): HTMLElement | null {
  const node = [...document.body.querySelectorAll('*')].find((el) => el.textContent === text && el.children.length === 0)
  return node instanceof HTMLElement ? node : null
}

function Harness(props: {
  readonly groups: readonly SelectorGroup[]
  readonly initial?: readonly string[]
  readonly onChange: (value: readonly string[]) => void
  readonly selectAll?: boolean
  readonly collapsible?: boolean
}): React.ReactElement {
  const [value, setValue] = useState<readonly string[]>(props.initial ?? [])
  return React.createElement(Selector, {
    kind: 'multi',
    emptyMeans: 'none',
    label: 'Cameras',
    groups: props.groups,
    value,
    selectAll: props.selectAll ?? true,
    collapsible: props.collapsible ?? false,
    onChange: (next: readonly string[]) => {
      setValue(next)
      props.onChange(next)
    },
    testID: 'sel',
  })
}

async function open(chip = 'Cameras'): Promise<void> {
  press(byText(chip)?.closest('[role="button"]') ?? null)
  await waitFor(() => expect(rows()).toBeGreaterThan(0))
}

describe('Selector — select all', () => {
  it('the header button ticks every row of every group, keeping what was ticked', async () => {
    setTestViewport(PHONE)
    const onChange = vi.fn()
    mountScreen(React.createElement(Harness, { groups: TWO_GROUPS, initial: ['b3'], onChange }))
    await open('Cameras 1')
    press(byText(i18n.t('v2.selector.selectAll'))?.closest('[role="button"]') ?? null)
    const last = onChange.mock.calls.at(-1)?.[0] as readonly string[]
    expect([...last].sort()).toEqual(
      [...TWO_GROUPS.flatMap((g) => g.options.map((o) => o.value))].sort(),
    )
  })

  it('without `selectAll` there is no button and no per-group action', async () => {
    setTestViewport(PHONE)
    mountScreen(React.createElement(Harness, { groups: TWO_GROUPS, onChange: vi.fn(), selectAll: false }))
    await open()
    expect(byText(i18n.t('v2.selector.selectAll'))).toBeNull()
    expect(document.body.querySelector('[data-testid$="-bulk"]')).toBeNull()
  })

  it("a group's own button ticks only that group; once all are ticked it reads Clear and unticks only them", async () => {
    setTestViewport(PHONE)
    const onChange = vi.fn()
    mountScreen(React.createElement(Harness, { groups: TWO_GROUPS, initial: ['b0'], onChange }))
    await open('Cameras 1')
    press(document.body.querySelector('[data-testid="sel-group-g-a-bulk"]'))
    expect([...(onChange.mock.calls.at(-1)?.[0] as readonly string[])].sort()).toEqual(['a0', 'a1', 'a2', 'b0'])
    await waitFor(() =>
      expect(document.body.querySelector('[data-testid="sel-group-g-a-bulk"]')?.textContent).toBe(
        i18n.t('v2.selector.clear'),
      ),
    )
    press(document.body.querySelector('[data-testid="sel-group-g-a-bulk"]'))
    expect(onChange.mock.calls.at(-1)?.[0]).toEqual(['b0'])
  })

  it('a search narrows Select all to what it leaves', async () => {
    setTestViewport(PHONE)
    const onChange = vi.fn()
    mountScreen(React.createElement(Harness, { groups: TWO_GROUPS, onChange }))
    await open()
    const search = document.body.querySelector('input')
    expect(search).not.toBeNull()
    fireEvent.change(search as Element, { target: { value: 'a' } })
    await waitFor(() => expect(row('b3')).toBeNull())
    press(byText(i18n.t('v2.selector.selectAll'))?.closest('[role="button"]') ?? null)
    expect([...(onChange.mock.calls.at(-1)?.[0] as readonly string[])].sort()).toEqual(['a0', 'a1', 'a2'])
  })
})

describe('Selector — a long list is windowed', () => {
  const MANY: readonly SelectorGroup[] = [
    { id: 'big', title: 'Sensors', options: Array.from({ length: 600 }, (_, n) => option('s', n)) },
  ]

  it('mounts a window of rows, not 600, and still ticks through it', async () => {
    setTestViewport(PHONE)
    const onChange = vi.fn()
    mountScreen(React.createElement(Harness, { groups: MANY, onChange }))
    await open()
    expect(rows()).toBeLessThan(120)
    press(row('s0'))
    expect(onChange).toHaveBeenLastCalledWith(['s0'])
  })

  it('Select all reaches rows that are not mounted', async () => {
    setTestViewport(PHONE)
    const onChange = vi.fn()
    mountScreen(React.createElement(Harness, { groups: MANY, onChange }))
    await open()
    press(byText(i18n.t('v2.selector.selectAll'))?.closest('[role="button"]') ?? null)
    expect((onChange.mock.calls.at(-1)?.[0] as readonly string[]).length).toBe(600)
  })

  it('a short list is not windowed: every row mounts', async () => {
    setTestViewport(PHONE)
    mountScreen(React.createElement(Harness, { groups: TWO_GROUPS, onChange: vi.fn() }))
    await open()
    expect(rows()).toBe(10)
  })
})

describe('Selector — toolbar, footer and an owner-run search', () => {
  it('draws the toolbar and footer around the list, and `searchable={false}` hides the built-in box', async () => {
    setTestViewport(PHONE)
    mountScreen(
      React.createElement(Selector, {
        kind: 'multi',
        emptyMeans: 'none',
        label: 'Cameras',
        groups: TWO_GROUPS,
        value: [],
        onChange: vi.fn(),
        searchable: false,
        toolbar: React.createElement('span', { 'data-testid': 'mark-toolbar' }, 'T'),
        footer: React.createElement('span', { 'data-testid': 'mark-footer' }, 'F'),
        testID: 'sel',
      }),
    )
    await open()
    expect(document.body.querySelector('[data-testid="mark-toolbar"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="mark-footer"]')).not.toBeNull()
    expect(document.body.querySelector('input')).toBeNull()
  })
})

describe('Selector — group header, collapse, focus', () => {
  const BIG: readonly SelectorGroup[] = [
    { id: 'small', title: 'Hall', options: [0, 1].map((n) => option('h', n)) },
    { id: 'big', title: 'Garden', options: Array.from({ length: 9 }, (_, n) => option('g', n)) },
  ]

  function groupHarness(initial: readonly string[], onChange: (v: readonly string[]) => void): React.ReactElement {
    return React.createElement(Harness, { groups: BIG, initial, onChange, collapsible: true })
  }

  it("a group header counts ITS OWN ticks as selected/total, never the selector's total", async () => {
    setTestViewport(PHONE)
    mountScreen(groupHarness(['g0', 'g1', 'h0'], vi.fn()))
    await open('Cameras 3')
    const head = (id: string): string => document.body.querySelector(`[data-testid="sel-group-${id}"]`)?.textContent ?? ''
    expect(head('small')).toContain('1/2')
    expect(head('big')).toContain('2/9')
    expect(head('small')).not.toContain('3')
  })

  it('a big group starts folded, a small one open; the chevron toggles it', async () => {
    setTestViewport(PHONE)
    mountScreen(groupHarness([], vi.fn()))
    await open()
    expect(row('h0')).not.toBeNull()
    expect(row('g0')).toBeNull()
    press(document.body.querySelector('[data-testid="sel-group-big"] [role="button"]'))
    await waitFor(() => expect(row('g0')).not.toBeNull())
    press(document.body.querySelector('[data-testid="sel-group-big"] [role="button"]'))
    await waitFor(() => expect(row('g0')).toBeNull())
  })

  it('Select all reaches rows in a folded group, and the group button reads Select all / Clear', async () => {
    setTestViewport(PHONE)
    const onChange = vi.fn()
    mountScreen(groupHarness([], onChange))
    await open()
    expect(row('g0')).toBeNull()
    press(byText(i18n.t('v2.selector.selectAll'))?.closest('[role="button"]') ?? null)
    expect((onChange.mock.calls.at(-1)?.[0] as readonly string[]).length).toBe(11)
    await waitFor(() =>
      expect(document.body.querySelector('[data-testid="sel-group-big-bulk"]')?.textContent).toBe(i18n.t('v2.selector.clear')),
    )
    // the folded group was reached: it now holds ticks, so it opens with its rows checked
    await waitFor(() => expect(row('g0')?.getAttribute('aria-checked')).toBe('true'))
  })

  it('after open, focus is inside the dialog, never on body and never on the Select all pill', async () => {
    setTestPlatform('web')
    setTestViewport(PHONE)
    mountScreen(React.createElement(Harness, { groups: TWO_GROUPS, onChange: vi.fn() }))
    await open()
    await waitFor(() => {
      const dialog = document.body.querySelector('[role="dialog"]')
      expect(dialog).not.toBeNull()
      expect(document.activeElement).not.toBe(document.body)
      expect(dialog?.contains(document.activeElement)).toBe(true)
      expect(document.activeElement?.getAttribute('role')).toBe('dialog')
      expect(document.activeElement?.getAttribute('aria-label')).not.toBeNull()
      expect(document.activeElement?.textContent).not.toBe(i18n.t('v2.selector.selectAll'))
    })
  })
})
