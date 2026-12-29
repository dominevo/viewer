/**
 * @vitest-environment jsdom
 *
 * The picker sheet's filter chips, MOUNTED: each is the kit `Selector`.
 *
 * Pinned: a chip states "All" until something is chosen; a tick reaches the
 * sheet as the new filters at once; the selector's All clears that facet
 * only; a facet that cannot narrow (one value) draws no chip; the Area chip
 * is disabled and says why while the areas read has not answered.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'

import { mountScreen } from '../../../testing/mount.js'
import { setTestViewport } from '../../../testing/viewport-control.js'
import i18n from '../../../app/i18n.js'
import { DeviceFilterBar, type DeviceFilterBarProps } from '../DeviceFilterBar.js'
import { PICKER_NO_AREAS, PICKER_NO_FILTERS, type PickerFilters } from '../device-picker-model.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const UI = 'v2.nc.devicePicker'
const TYPES = [
  { key: 'camera', label: 'camera', count: 4 },
  { key: 'sensor', label: 'sensor', count: 2 },
]

function mount(overrides: Partial<DeviceFilterBarProps> = {}) {
  setTestViewport({ width: 390, height: 844 })
  const onFiltersChange = vi.fn<(next: PickerFilters) => void>()
  const view = mountScreen(
    React.createElement(DeviceFilterBar, {
      filters: PICKER_NO_FILTERS,
      onFiltersChange,
      typeOptions: TYPES,
      areaOptions: [],
      locationOptions: [],
      areas: PICKER_NO_AREAS,
      searchPlaceholder: 'MARK-Search',
      ...overrides,
    }),
  )
  return { ...view, onFiltersChange }
}

const chip = (facet: string): Element | null =>
  document.body.querySelector(`[data-testid="picker-filter-${facet}"] [role="button"]`)
const option = (facet: string, key: string): Element | null =>
  document.body.querySelector(`[data-testid="picker-filter-${facet}-option-${key}"]`)

describe('DeviceFilterBar', () => {
  it('a chip says All, and a tick reaches the sheet as the new filters', async () => {
    const { onFiltersChange } = mount()
    expect(chip('type')?.textContent).toBe(`${i18n.t(`${UI}.filter.type`)} · ${i18n.t(`${UI}.filter.all`)}`)
    const trigger = chip('type')
    if (trigger) fireEvent.click(trigger)
    await waitFor(() => expect(option('type', 'sensor')).not.toBeNull())
    const row = option('type', 'sensor')
    if (row) fireEvent.click(row)
    expect(onFiltersChange).toHaveBeenLastCalledWith({ ...PICKER_NO_FILTERS, types: ['sensor'] })
  })

  it('the selector\'s All clears that facet and leaves the others', async () => {
    const filters: PickerFilters = { ...PICKER_NO_FILTERS, types: ['camera'], locations: ['x'] }
    const { onFiltersChange } = mount({ filters })
    const trigger = chip('type')
    if (trigger) fireEvent.click(trigger)
    await waitFor(() => expect(option('type', 'camera')).not.toBeNull())
    expect(option('type', 'camera')?.getAttribute('aria-checked')).toBe('true')
    const all = [...document.body.querySelectorAll('[role="button"]')].find(
      (el) => el.textContent === i18n.t('v2.selector.all'),
    )
    expect(all).toBeDefined()
    if (all) fireEvent.click(all)
    expect(onFiltersChange).toHaveBeenLastCalledWith({ ...filters, types: [] })
  })

  it('a facet with one value draws no chip', () => {
    mount({ typeOptions: TYPES.slice(0, 1) })
    expect(chip('type')).toBeNull()
  })

  it('the Area chip is disabled and says why while the areas read has not answered', () => {
    mount({ areas: { state: 'pending' } })
    const area = chip('area')
    expect(area?.textContent).toContain(i18n.t(`${UI}.filter.areasLoading`))
    expect(area?.getAttribute('aria-disabled')).toBe('true')
  })
})
