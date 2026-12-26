/**
 * A hub for the designer's dev screen: `deviceManager.search` answered from {@link STATION} and {@link OUTDOOR} the way
 * the real one does it (a device carries only the values of the capabilities that are asked for). Reaches no hub.
 */
import type { DeviceSearchInput, DeviceSearchItem, DeviceSearchResult } from '@dominevo/types'

import type { ConnectionContextValue } from '../../../connection/ConnectionProvider.js'
import { EMPTY_SEARCH, OUTDOOR, STATION } from './designer-fixtures.js'

const DEVICES: readonly DeviceSearchItem[] = [STATION, OUTDOOR]

export function answerSearch(input: DeviceSearchInput): DeviceSearchResult {
  const caps = input.requires?.caps ?? []
  const text = input.text?.toLowerCase() ?? ''
  const ids = input.ids
  const items = DEVICES.filter((d) => (ids === undefined ? d.name.toLowerCase().includes(text) : ids.includes(d.id))).map((d) => ({
    ...d,
    values: d.values.filter((v) => caps.includes(v.cap)),
  }))
  return {
    ...EMPTY_SEARCH,
    items,
    missingIds: (ids ?? []).filter((id) => !DEVICES.some((d) => d.id === id)),
    total: items.length,
    compatibleTotal: items.length,
    fleetTotal: DEVICES.length,
  }
}

/** Today's extremes of the station's temperature, in its base unit; nothing recorded for any other value. */
function answerValues(input: { readonly items: readonly { readonly path?: string; readonly today?: boolean }[] }): unknown {
  return { items: input.items.map((item) => ({ value: 12.5, ...(item.today === true ? { today: item.path === 'temperature' ? { min: 8.2, max: 16.4 } : null } : {}) })) }
}

export function fixtureConnection(): ConnectionContextValue {
  const system = {
    trpcClient: {
      deviceManager: { search: { query: (input: DeviceSearchInput) => Promise.resolve(answerSearch(input)) } },
      deviceTiles: { readValues: { query: (input: Parameters<typeof answerValues>[0]) => Promise.resolve(answerValues(input)) } },
    },
  }
  const controller = { getSystem: () => system }
  // Documented boundary: a dev-only stand-in for the live controller, holding just what the picker's reads walk.
  return { controller, state: 'connected', startingUp: false } as unknown as ConnectionContextValue
}
