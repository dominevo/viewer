/**
 * @vitest-environment jsdom
 *
 * While the app is still connecting, a list of devices waits with placeholders: it never draws the present rows first
 * and the hub's Rows after, and what it had read stays drawn. With no connection at all the present rows are drawn.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { deliverLayoutTo } from '../../testing/layout-control.js'
import { ThemeProvider } from '../../theme/theme-provider.js'
import { DeviceRowList } from '../DeviceRowList.js'
import { KITCHEN_ID, levelsClient } from '../fixtures/row-fixtures.js'
import { LevelsFixtureHub } from '../level-client.js'
import { useLevelData } from '../use-level-data.js'
import { itemOf, WIDE_LIST } from './row-test-kit.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const h = React.createElement
const ITEMS = [itemOf(KITCHEN_ID, () => undefined)]

function List({ fallbackPending }: { readonly fallbackPending: boolean }): React.JSX.Element {
  const data = useLevelData([KITCHEN_ID])
  return h(DeviceRowList, { items: ITEMS, data, fallbackPending, renderFallback: () => h('span', { 'data-testid': 'present-row' }) })
}

/** `hub: null` = the list reads through the app's connection, in the state the stub reports. */
function tree(queries: QueryClient, hub: Record<string, unknown> | null, fallbackPending = false): React.ReactElement {
  return h(QueryClientProvider, { client: queries }, h(LevelsFixtureHub.Provider, { value: hub }, h(ThemeProvider, null, h(List, { fallbackPending }))))
}

function mount(hub: Record<string, unknown> | null, fallbackPending = false): { readonly show: (next: Record<string, unknown> | null) => void } {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(tree(queries, hub, fallbackPending))
  deliverLayoutTo(screen.getByTestId('device-row-list'), { width: WIDE_LIST, height: 300 })
  return { show: (next) => act(() => view.rerender(tree(queries, next, fallbackPending))) }
}

afterEach(() => {
  cleanup()
  resetStubConnection()
})

describe('a device list while the app connects', () => {
  it('waits with a placeholder, then draws the Row, never the present row', async () => {
    setStubConnection({ state: 'connecting', hasSystem: false })
    const list = mount(null)
    expect(screen.getByTestId(`device-row-pending-${KITCHEN_ID}`)).toBeTruthy()
    expect(screen.queryByTestId('present-row')).toBeNull()
    list.show(levelsClient().client)
    expect(screen.queryByTestId('present-row')).toBeNull()
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
  })

  it('draws the present row when there is no connection', () => {
    setStubConnection({ state: 'disconnected', hasSystem: false })
    mount(null)
    expect(screen.getByTestId('present-row')).toBeTruthy()
  })

  it('keeps the Row it had read while it connects again', async () => {
    const list = mount(levelsClient().client)
    await screen.findByTestId(`device-row-${KITCHEN_ID}`)
    setStubConnection({ state: 'connecting', hasSystem: false })
    list.show(null)
    expect(screen.getByTestId(`device-row-${KITCHEN_ID}`)).toBeTruthy()
    expect(screen.queryByTestId('present-row')).toBeNull()
  })

  it('waits for what the present rows are drawn from', () => {
    setStubConnection({ state: 'disconnected', hasSystem: false })
    mount(null, true)
    expect(screen.queryByTestId('present-row')).toBeNull()
    expect(screen.getByTestId(`device-row-pending-${KITCHEN_ID}`)).toBeTruthy()
  })
})
