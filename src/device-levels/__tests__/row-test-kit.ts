/** A stand-in hub and a Row list over it, for the Row specs. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import React from 'react'

import { deliverLayoutTo } from '../../testing/layout-control.js'
import { ThemeProvider } from '../../theme/theme-provider.js'
import { DeviceRowList, type LevelListItem } from '../DeviceRowList.js'
import { BLIND_ID, DOOR_ID, HALL_ID, KITCHEN_ID, levelsClient, type LevelsClientOptions } from '../fixtures/row-fixtures.js'
import type { RemoteTarget } from '../row-types.js'
import { LevelsFixtureHub } from '../level-client.js'
import type { OwnChoices } from '../stand-in.js'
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

interface HarnessProps {
  readonly items: readonly LevelListItem[]
  /** The host may open a device's remote; absent = this person may not. */
  readonly onOpenRemote?: (target: RemoteTarget) => void
  /** The person's own choices. */
  readonly choices?: OwnChoices
}

function Harness({ items, onOpenRemote, choices }: HarnessProps): React.JSX.Element {
  const data = useLevelData(items.map((i) => i.deviceId), choices)
  return h(DeviceRowList, {
    items,
    data,
    onOpenRemote,
    renderFallback: (item: LevelListItem) => h('span', { 'data-testid': `fallback-${item.deviceId}` }, item.name),
  })
}

function tree(hub: ReturnType<typeof levelsClient>, queries: QueryClient, items: readonly LevelListItem[], onOpenRemote?: HarnessProps['onOpenRemote'], choices?: OwnChoices): React.ReactElement {
  return h(
    QueryClientProvider,
    { client: queries },
    h(LevelsFixtureHub.Provider, { value: hub.client }, h(ThemeProvider, null, h(Harness, { items, onOpenRemote, choices }))),
  )
}

export type Mounted = ReturnType<typeof levelsClient> & {
  readonly update: (items: readonly LevelListItem[], choices?: OwnChoices) => void
  /** Reads the hub again, as its next poll would. */
  readonly refresh: () => Promise<void>
}

/** A list wide enough for two columns: the two-level Row. */
export const WIDE_LIST = 808
/** A phone's list: one column, the compact Row. */
export const PHONE_LIST = 358

/** Mounts the list and delivers its width (jsdom runs no layout); `null` leaves it unmeasured. */
export function mount(items: readonly LevelListItem[], options: LevelsClientOptions = {}, listWidth: number | null = WIDE_LIST, onOpenRemote?: HarnessProps['onOpenRemote'], choices?: OwnChoices): Mounted {
  const hub = levelsClient(options)
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(tree(hub, queries, items, onOpenRemote, choices))
  if (listWidth !== null) deliverLayoutTo(screen.getByTestId('device-row-list'), { width: listWidth, height: 300 })
  return {
    ...hub,
    update: (next, nextChoices) => view.rerender(tree(hub, queries, next, onOpenRemote, nextChoices)),
    refresh: () => act(() => queries.invalidateQueries()),
  }
}

export const nodeOf = (testId: string): HTMLElement => screen.getByTestId(testId)

/** The right side of a row, left to right: `stepper` or an action id. */
export function rightOf(id: number): readonly string[] {
  const stepper = `device-row-stepper-${id}`
  const action = `device-row-action-${id}-`
  return Array.from(nodeOf(`device-row-actions-${id}`).querySelectorAll('[data-testid]'))
    .map((n) => n.getAttribute('data-testid') ?? '')
    .filter((testId) => testId === stepper || testId.startsWith(action))
    .map((testId) => (testId === stepper ? 'stepper' : testId.slice(action.length)))
}
