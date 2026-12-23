/** A stand-in hub and a Row list over it, for the Row specs. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import React from 'react'

import { deliverLayoutTo } from '../../testing/layout-control.js'
import { ThemeProvider } from '../../theme/theme-provider.js'
import { DeviceRowList, type LevelListItem } from '../DeviceRowList.js'
import { BLIND_ID, DOOR_ID, HALL_ID, KITCHEN_ID, levelsClient, type LevelsClientOptions } from '../fixtures/row-fixtures.js'
import { LevelsFixtureHub } from '../level-client.js'
import { useLevelData } from '../use-level-data.js'

const NAMES: Readonly<Record<number, string>> = {
  [KITCHEN_ID]: 'Kitchen',
  [BLIND_ID]: 'Living room blind',
  [DOOR_ID]: 'Front door',
  [HALL_ID]: 'Hallway',
}

export function itemOf(id: number, onOpen: () => void, online = true): LevelListItem {
  return { deviceId: id, name: NAMES[id] ?? `Device ${id}`, online, openLabel: `Open ${id}`, onOpen }
}

const h = React.createElement

function Harness({ items }: { readonly items: readonly LevelListItem[] }): React.JSX.Element {
  const data = useLevelData(items.map((i) => i.deviceId))
  return h(DeviceRowList, {
    items,
    data,
    renderFallback: (item: LevelListItem) => h('span', { 'data-testid': `fallback-${item.deviceId}` }, item.name),
  })
}

function tree(hub: ReturnType<typeof levelsClient>, queries: QueryClient, items: readonly LevelListItem[]): React.ReactElement {
  return h(
    QueryClientProvider,
    { client: queries },
    h(LevelsFixtureHub.Provider, { value: hub.client }, h(ThemeProvider, null, h(Harness, { items }))),
  )
}

export type Mounted = ReturnType<typeof levelsClient> & { readonly update: (items: readonly LevelListItem[]) => void }

/** A list wide enough for two columns: the two-level Row. */
export const WIDE_LIST = 808
/** A phone's list: one column, the compact Row. */
export const PHONE_LIST = 358

/** Mounts the list and delivers its width (jsdom runs no layout); `null` leaves it unmeasured. */
export function mount(items: readonly LevelListItem[], options: LevelsClientOptions = {}, listWidth: number | null = WIDE_LIST): Mounted {
  const hub = levelsClient(options)
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(tree(hub, queries, items))
  if (listWidth !== null) deliverLayoutTo(screen.getByTestId('device-row-list'), { width: listWidth, height: 300 })
  return { ...hub, update: (next) => view.rerender(tree(hub, queries, next)) }
}

export const nodeOf = (testId: string): HTMLElement => screen.getByTestId(testId)
