/**
 * @vitest-environment jsdom
 *
 * The place of the on-demand player (planning#909): what draws it loads with the first request, and a request nobody can
 * serve is told and dropped.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { Platform } from 'react-native'

import { log } from '../../lib/logger.js'
import { useOnDemandPlayerStore } from '../../store/ondemand-player-store.js'
import { mountScreen } from '../../testing/mount.js'
import { lazyBlock } from '../../lib/lazy-block.js'
import { cornerPosition, onDemandArea, resolveOnDemandBox } from '../../lib/ondemand-geometry.js'
import { onDemandInsets } from '../../lib/ondemand-insets.js'
import { TEST_INSETS } from '../../testing/native-stubs/safe-area-context.js'
import { setTestViewport } from '../../testing/viewport-control.js'
import { contribute } from '../contributions.js'
import { OnDemandPlayerPlace, PLAYER_PRELOAD_AFTER_MS } from '../OnDemandPlayerPlace.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const NOT_AVAILABLE = 'The player is not available'
const ask = (deviceId = 7): void => act(() => useOnDemandPlayerStore.getState().open({ deviceId, atMs: 'live' }))
const settled = (): Promise<void> => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
/** What stands for the player: it draws the camera it was asked for, as the real one does. */
const Player = (): React.JSX.Element => React.createElement('div', { 'data-testid': 'player' }, String(useOnDemandPlayerStore((s) => s.request?.deviceId)))
/** A player whose code arrives when the spec says so. */
function loadsLater(): { readonly arrive: () => Promise<void>; readonly fail: () => Promise<void> } {
  let settle: { ok: (component: typeof Player) => void; no: (error: Error) => void } | null = null
  const code = new Promise<typeof Player>((ok, no) => { settle = { ok, no } })
  contribute({ onDemandPlayer: lazyBlock(() => code) })
  return { arrive: () => act(async () => settle?.ok(Player)), fail: () => act(async () => settle?.no(new Error('the file is gone'))) }
}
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

  it('on the web the notice says that reloading the page helps', async () => {
    vi.spyOn(Platform, 'OS', 'get').mockReturnValue('web')
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    contribute({ onDemandPlayer: lazyBlock(() => Promise.reject(new Error('offline'))) })
    mountScreen(React.createElement(OnDemandPlayerPlace))
    ask()
    await waitFor(() => expect(screen.getByText(/reload the page/)).toBeTruthy())
  })

  it('a first load that failed does not take the player away: the second press draws it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const load = vi.fn(async () => Player).mockRejectedValueOnce(new Error('offline'))
    contribute({ onDemandPlayer: lazyBlock(load) })
    mountScreen(React.createElement(OnDemandPlayerPlace))
    ask()
    await waitFor(() => expect(screen.getByText(NOT_AVAILABLE)).toBeTruthy())
    expect(request()).toBeNull()
    ask()
    await waitFor(() => expect(screen.getByTestId('player').textContent).toBe('7'))
    expect(load).toHaveBeenCalledTimes(2)
  })
})

describe('while the player loads', () => {
  const PHONE = { width: 390, height: 844 }
  beforeEach(() => setTestViewport(PHONE))

  it('a box stands where the player will be, at the stored size and corner', async () => {
    const code = loadsLater()
    useOnDemandPlayerStore.setState({ prefs: { size: 'compact', corner: 'topLeft' }, hydrated: true })
    mountScreen(React.createElement(OnDemandPlayerPlace), { pathname: '/cameras' })
    expect(screen.queryByTestId('ondemand-player-loading')).toBeNull()
    ask()
    const insets = onDemandInsets({ pathname: '/cameras', safe: TEST_INSETS, railShown: false })
    const box = resolveOnDemandBox('compact', onDemandArea(PHONE, insets))
    const at = cornerPosition('topLeft', box, PHONE, insets)
    const { left, top, width, height } = screen.getByTestId('ondemand-player-loading').style
    expect([left, top, width, height].map(parseFloat)).toEqual([at.x, at.y, box.width, box.height])
    await code.arrive()
    expect(screen.getByTestId('player')).toBeTruthy()
    expect(screen.queryByTestId('ondemand-player-loading')).toBeNull()
  })

  it('another camera asked for meanwhile is the one it opens on', async () => {
    const code = loadsLater()
    mountScreen(React.createElement(OnDemandPlayerPlace))
    ask(7)
    ask(9)
    expect(screen.getByTestId('ondemand-player-loading')).toBeTruthy()
    await code.arrive()
    expect(screen.getByTestId('player').textContent).toBe('9')
  })

  it('closed meanwhile, nothing opens when the code arrives', async () => {
    const code = loadsLater()
    mountScreen(React.createElement(OnDemandPlayerPlace))
    ask()
    act(() => useOnDemandPlayerStore.getState().close())
    expect(screen.queryByTestId('ondemand-player-loading')).toBeNull()
    await code.arrive()
    expect(screen.queryByTestId('player')).toBeNull()
  })

  it('closed meanwhile, a load that then fails tells nobody, and the next press loads again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let refuse = (_error: Error): void => undefined
    const load = vi.fn(async () => Player).mockImplementationOnce(() => new Promise((_ok, no) => { refuse = no }))
    contribute({ onDemandPlayer: lazyBlock(load) })
    mountScreen(React.createElement(OnDemandPlayerPlace))
    ask()
    act(() => useOnDemandPlayerStore.getState().close())
    await act(async () => refuse(new Error('offline')))
    expect(screen.queryByText(NOT_AVAILABLE)).toBeNull()
    ask()
    await settled()
    expect(screen.getByTestId('player')).toBeTruthy()
  })
})

describe('the player fetched ahead, on the web', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(Platform, 'OS', 'get').mockReturnValue('web')
  })
  afterEach(() => { vi.useRealTimers() })

  it('not at the start, once the app is idle, and the press asks for no second copy', async () => {
    const load = vi.fn(async () => Player)
    contribute({ onDemandPlayer: lazyBlock(load) })
    mountScreen(React.createElement(OnDemandPlayerPlace))
    await act(() => vi.advanceTimersByTimeAsync(PLAYER_PRELOAD_AFTER_MS - 1))
    expect(load).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(load).toHaveBeenCalledTimes(1)
    ask()
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByTestId('player')).toBeTruthy()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('never in the phone app, whose code is already there', async () => {
    vi.spyOn(Platform, 'OS', 'get').mockReturnValue('ios')
    const load = vi.fn(async () => Player)
    contribute({ onDemandPlayer: lazyBlock(load) })
    mountScreen(React.createElement(OnDemandPlayerPlace))
    await act(() => vi.advanceTimersByTimeAsync(PLAYER_PRELOAD_AFTER_MS * 2))
    expect(load).not.toHaveBeenCalled()
  })

  it('not once its place is gone', async () => {
    const load = vi.fn(async () => Player)
    contribute({ onDemandPlayer: lazyBlock(load) })
    mountScreen(React.createElement(OnDemandPlayerPlace)).unmount()
    await vi.advanceTimersByTimeAsync(PLAYER_PRELOAD_AFTER_MS * 2)
    expect(load).not.toHaveBeenCalled()
  })
})
