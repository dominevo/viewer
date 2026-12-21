/**
 * @vitest-environment jsdom
 *
 * `fitItems` narrows what the picker lists (a device left with nothing that fits is hidden); without it the list is
 * what the hub answered.
 */
import { describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { DeviceType, type DeviceSearchItem } from '@dominevo/types'

const answer = vi.hoisted(() => ({ items: [] as unknown[] }))
vi.mock('../use-device-search.js', () => ({
  SEARCH_DEBOUNCE_MS: 0,
  useDebouncedValue: (value: unknown) => value,
  useDeviceValueSearch: () => ({ items: answer.items, first: undefined, isPending: false, isError: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() }),
  useResolvedDevices: () => ({ result: undefined, isError: false }),
}))
vi.mock('../../../store/server-scope.js', () => ({ useServerScopeStore: (select: (s: { serverId: string }) => unknown) => select({ serverId: 'hub-a' }) }))

import { useDeviceValueBrowse } from '../use-device-value-browse.js'

const item = (id: number, reading: string): DeviceSearchItem =>
  ({ id, name: `d${String(id)}`, type: DeviceType.Sensor, location: null, integrationId: null, integrationLabel: null, compatible: true, online: true, disabled: false, values: [{ cap: 'sensor', path: 'x', label: 'X', reading }] })

const options = { recentIds: [], enabled: true } as const
const numbersOnly = (items: readonly DeviceSearchItem[]): readonly DeviceSearchItem[] => items.filter((i) => /^\d/.test(i.values[0]?.reading ?? ''))

describe('useDeviceValueBrowse fitItems', () => {
  it('hides what does not fit', () => {
    answer.items = [item(1, '5 %'), item(2, 'Open')]
    const { result } = renderHook(() => useDeviceValueBrowse({ ...options, fitItems: numbersOnly }))
    expect(result.current.items.map((i) => i.id)).toEqual([1])
  })

  it('leaves the list unchanged when the prop is absent', () => {
    answer.items = [item(1, '5 %'), item(2, 'Open')]
    const { result } = renderHook(() => useDeviceValueBrowse(options))
    expect(result.current.items.map((i) => i.id)).toEqual([1, 2])
  })
})
