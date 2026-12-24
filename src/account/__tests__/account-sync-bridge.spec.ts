/**
 * @vitest-environment jsdom
 *
 * When the bridge lets the account sync run (planning#1558): only for the hub
 * whose session is on screen, and never while that hub's copies may be another
 * person's.
 */
import { act, cleanup, render } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { log } from '../../lib/logger.js'
import { useServerScopeStore } from '../../store/server-scope.js'
import type { AccountSyncStatus } from '../account-settings-sync.js'
import { useAccountSyncStore } from '../account-sync-store.js'
import { AccountSyncBridge } from '../AccountSyncBridge.js'

interface FakeSession {
  readonly server: { readonly id: string } | null
  readonly accountUnsettled: boolean
}

const world = vi.hoisted(() => ({
  session: { server: null, accountUnsettled: false } as FakeSession,
  controller: {},
  started: [] as string[],
  stop: vi.fn(),
}))
const SYNCED: AccountSyncStatus = { state: 'synced', lastSyncedAt: 1, error: null }

vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => world.session }))
vi.mock('../../connection/ConnectionProvider.js', () => ({ useConnection: () => ({ controller: world.controller }) }))
vi.mock('../account-settings-sync.js', async (original) => ({
  ...(await original<typeof import('../account-settings-sync.js')>()),
  createAccountSettingsSync: () => ({
    start: async (serverId: string) => void world.started.push(serverId),
    stop: world.stop,
    poll: async () => undefined,
    flush: async () => undefined,
    copyFrom: async () => undefined,
    status: () => SYNCED,
  }),
}))

function show(session: FakeSession): void {
  world.session = session
  mounted.rerender(React.createElement(AccountSyncBridge))
}
let mounted: ReturnType<typeof render>

const bind = (serverId: string): void => act(() => useServerScopeStore.getState().bind(serverId))

beforeEach(() => {
  world.started = []
  world.session = { server: { id: 'first' }, accountUnsettled: false }
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('AccountSyncBridge', () => {
  it('does not sync the hub left behind while the stores are still bound to it', () => {
    bind('first')
    world.session = { server: { id: 'second' }, accountUnsettled: false }
    mounted = render(React.createElement(AccountSyncBridge))
    expect(world.started).toEqual([])
    bind('second')
    expect(world.started).toEqual(['second'])
  })

  it('stays off, says so and does not claim to be synced while the copies are unsettled', () => {
    const warn = vi.spyOn(log, 'warn')
    bind('first')
    world.session = { server: { id: 'first' }, accountUnsettled: true }
    mounted = render(React.createElement(AccountSyncBridge))
    expect(world.started).toEqual([])
    expect(useAccountSyncStore.getState().status.state).toBe('local-only')
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith('prefs', expect.stringContaining('stays off'), { serverId: 'first' })
  })

  it('starts by itself once they are settled', () => {
    bind('first')
    world.session = { server: { id: 'first' }, accountUnsettled: true }
    mounted = render(React.createElement(AccountSyncBridge))
    show({ server: { id: 'first' }, accountUnsettled: false })
    expect(world.started).toEqual(['first'])
  })
})
