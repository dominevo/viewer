/**
 * @vitest-environment jsdom
 *
 * The place of the on-demand player (planning#909): what draws it loads with the first request, and a request nobody can
 * serve is told and dropped.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { log } from '../../lib/logger.js'
import { useOnDemandPlayerStore } from '../../store/ondemand-player-store.js'
import { mountScreen } from '../../testing/mount.js'
import { contribute } from '../contributions.js'
import { OnDemandPlayerPlace } from '../OnDemandPlayerPlace.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const NOT_AVAILABLE = 'The player is not available'
const ask = (): void => act(() => useOnDemandPlayerStore.getState().open({ deviceId: 7, atMs: 'live' }))
const request = () => useOnDemandPlayerStore.getState().request

beforeEach(() => useOnDemandPlayerStore.setState({ request: null, hydrated: false }))
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('the place of the on-demand player', () => {
  // First: a place that was filled stays filled.
  it('with nobody to draw it, a request is told, logged and dropped', async () => {
    const warn = vi.spyOn(log, 'warn')
    mountScreen(React.createElement(OnDemandPlayerPlace))
    expect(screen.queryByText(NOT_AVAILABLE)).toBeNull()
    ask()
    await waitFor(() => expect(screen.getByText(NOT_AVAILABLE)).toBeTruthy())
    expect(request()).toBeNull()
    expect(warn).toHaveBeenCalledWith('ondemand', expect.any(String), { tags: { deviceId: 7 } })
  })

  it('loads what draws it with the first request; the stored box is read before', async () => {
    const load = vi.fn(async () => ({ default: () => React.createElement('div', { 'data-testid': 'player' }) }))
    contribute({ onDemandPlayer: React.lazy(load) })
    mountScreen(React.createElement(OnDemandPlayerPlace))
    await waitFor(() => expect(useOnDemandPlayerStore.getState().hydrated).toBe(true))
    expect(load).not.toHaveBeenCalled()
    ask()
    await waitFor(() => expect(screen.getByTestId('player')).toBeTruthy())
    act(() => useOnDemandPlayerStore.getState().close())
    expect(screen.queryByTestId('player')).toBeNull()
  })

  it('a player that does not load is told and dropped too', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    contribute({ onDemandPlayer: React.lazy<React.ComponentType>(() => Promise.reject(new Error('the file is gone'))) })
    mountScreen(React.createElement(OnDemandPlayerPlace))
    ask()
    await waitFor(() => expect(screen.getByText(NOT_AVAILABLE)).toBeTruthy())
    expect(request()).toBeNull()
  })
})
