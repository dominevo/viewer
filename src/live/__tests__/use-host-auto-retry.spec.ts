/**
 * @vitest-environment jsdom
 *
 * The host's retry loop against the app's own hub connection, driven through
 * the real hook with fake timers. `host-retry-schedule.spec.ts` pins the
 * ladder; this pins WHEN the ladder may run: a rebuild reloads the page from
 * the hub, so with the hub away it can only fail, and it throws away the inner
 * loop that would have come back by itself.
 */
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/logger.js', () => ({
  log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
}))

import { setTestAppState } from '../../testing/app-state-control.js'
import { FAST_FIRST_DELAY_MS, HOST_RETRY_POLICY } from '../host-retry-schedule.js'
import type { PlayerRetrier } from '../embed-player-messages.js'
import type { PlayerConnectionState, PlayerStatus } from '../live-view-types.js'
import { PAGE_SILENT_MS, useHostAutoRetry, type HostRetryConnection } from '../use-host-auto-retry.js'

const UP: HostRetryConnection = { state: 'connected', startingUp: false }
/** What a drop looks like for its first seconds, and again while redialling. */
const REDIALLING: HostRetryConnection = { state: 'connecting', startingUp: false }
const OFFLINE: HostRetryConnection = { state: 'disconnected', startingUp: false }
const COLD_START: HostRetryConnection = { state: 'connecting', startingUp: true }

const WATCHDOG_MS = 25_000
const TEN_MINUTES_MS = 600_000

interface LoopProps {
  readonly state: PlayerConnectionState
  readonly connection: HostRetryConnection
  readonly retry?: PlayerRetrier
}

const statusOf = ({ state, retry }: Omit<LoopProps, 'connection'>): PlayerStatus =>
  retry === undefined ? { state } : { state, retry }

function mount(initialProps: LoopProps) {
  const rebuild = vi.fn<(byPerson: boolean) => void>()
  const askPage = vi.fn<() => void>()
  const hook = renderHook(
    ({ status, connection }: { readonly status: PlayerStatus; readonly connection: HostRetryConnection }) =>
      useHostAutoRetry({ deviceId: 7, status, connection, rebuild, askPage }),
    { initialProps: { status: statusOf(initialProps), connection: initialProps.connection } },
  )
  const set = (state: PlayerConnectionState, connection: HostRetryConnection, retry?: PlayerRetrier): void =>
    hook.rerender({ status: statusOf({ state, retry }), connection })
  const settling = (): boolean => hook.result.current.settling
  const retryNow = (): void => act(() => hook.result.current.retryNow())
  return { rebuild, askPage, set, settling, retryNow }
}

const wait = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  setTestAppState('active')
  vi.useRealTimers()
})

describe('a rebuild says whether a person asked, for a page that a person opens may wake the camera', () => {
  it('after an error, by itself: no', () => {
    const { rebuild } = mount({ state: 'error', connection: UP })
    wait(FAST_FIRST_DELAY_MS)
    expect(rebuild.mock.calls).toEqual([[false]])
  })
  it('stuck, by itself: no', () => {
    const { rebuild } = mount({ state: 'connecting', connection: UP })
    wait(WATCHDOG_MS)
    expect(rebuild.mock.calls).toEqual([[false]])
  })
  it('gone silent, by itself: no', () => {
    const { rebuild } = mount({ state: 'error', connection: UP, retry: 'page' })
    wait(PAGE_SILENT_MS)
    expect(rebuild.mock.calls).toEqual([[false]])
  })
  it('a tap: yes', () => {
    const { rebuild, retryNow } = mount({ state: 'error', connection: UP })
    retryNow()
    expect(rebuild.mock.calls).toEqual([[true]])
  })
})

describe('useHostAutoRetry while the hub is away', () => {
  for (const [name, away] of [['redialling', REDIALLING], ['offline', OFFLINE]] as const) {
    it(`error, ${name}: never rebuilds, however long`, () => {
      const { rebuild } = mount({ state: 'error', connection: away })
      wait(TEN_MINUTES_MS)
      expect(rebuild).not.toHaveBeenCalled()
    })

    it(`connecting, ${name}: the watchdog is held`, () => {
      const { rebuild } = mount({ state: 'connecting', connection: away })
      wait(TEN_MINUTES_MS)
      expect(rebuild).not.toHaveBeenCalled()
    })
  }

  it('a drop during the fast delay stops the rebuild already scheduled', () => {
    const { rebuild, set } = mount({ state: 'error', connection: UP })
    wait(FAST_FIRST_DELAY_MS - 1)
    set('error', REDIALLING)
    wait(TEN_MINUTES_MS)
    expect(rebuild).not.toHaveBeenCalled()
  })

  it('the inner loop cycling error and connecting while away spends no attempt', () => {
    const { rebuild, set } = mount({ state: 'error', connection: OFFLINE })
    for (let i = 0; i <= HOST_RETRY_POLICY.maxAttempts; i += 1) {
      set('connecting', OFFLINE)
      wait(WATCHDOG_MS)
      set('error', OFFLINE)
      wait(WATCHDOG_MS)
    }
    expect(rebuild).not.toHaveBeenCalled()
    set('error', UP)
    wait(FAST_FIRST_DELAY_MS)
    expect(rebuild).toHaveBeenCalledTimes(1)
  })

  it('a first error is held back for the fast delay only, then shown', () => {
    const { settling } = mount({ state: 'error', connection: OFFLINE })
    expect(settling()).toBe(true)
    wait(FAST_FIRST_DELAY_MS)
    expect(settling()).toBe(false)
  })

  it('a manual retry rebuilds now', () => {
    const { rebuild, retryNow } = mount({ state: 'error', connection: OFFLINE })
    retryNow()
    expect(rebuild).toHaveBeenCalledTimes(1)
  })
})

describe('useHostAutoRetry when the hub is back', () => {
  it('still in error: rebuilds after the fast delay, not before', () => {
    const { rebuild, set } = mount({ state: 'error', connection: OFFLINE })
    wait(TEN_MINUTES_MS)
    set('error', UP)
    wait(FAST_FIRST_DELAY_MS - 1)
    expect(rebuild).not.toHaveBeenCalled()
    wait(1)
    expect(rebuild).toHaveBeenCalledTimes(1)
  })

  it('the attempts made before the drop was seen do not slow the return', () => {
    const { rebuild, set } = mount({ state: 'error', connection: UP })
    wait(FAST_FIRST_DELAY_MS)
    set('connecting', UP)
    set('error', UP)
    set('error', OFFLINE)
    wait(TEN_MINUTES_MS)
    expect(rebuild).toHaveBeenCalledTimes(1)
    set('error', UP)
    wait(FAST_FIRST_DELAY_MS)
    expect(rebuild).toHaveBeenCalledTimes(2)
  })

  it('the inner loop goes first: connecting then playing cancels the rebuild', () => {
    const { rebuild, set } = mount({ state: 'error', connection: OFFLINE })
    set('error', UP)
    wait(FAST_FIRST_DELAY_MS - 1)
    set('connecting', UP)
    wait(WATCHDOG_MS - 1)
    set('playing', UP)
    wait(TEN_MINUTES_MS)
    expect(rebuild).not.toHaveBeenCalled()
  })

  it('still connecting: the watchdog counts from the return', () => {
    const { rebuild, set } = mount({ state: 'connecting', connection: OFFLINE })
    wait(TEN_MINUTES_MS)
    set('connecting', UP)
    wait(WATCHDOG_MS - 1)
    expect(rebuild).not.toHaveBeenCalled()
    wait(1)
    expect(rebuild).toHaveBeenCalledTimes(1)
  })
})

describe('useHostAutoRetry with the hub there', () => {
  for (const [name, connection] of [['connected', UP], ['cold start', COLD_START]] as const) {
    it(`${name}: an error is rebuilt after the fast delay, hidden until then`, () => {
      const { rebuild, settling } = mount({ state: 'error', connection })
      expect(settling()).toBe(true)
      wait(FAST_FIRST_DELAY_MS)
      expect(rebuild).toHaveBeenCalledTimes(1)
    })

    it(`${name}: a stuck connecting is rebuilt by the watchdog`, () => {
      const { rebuild } = mount({ state: 'connecting', connection })
      wait(WATCHDOG_MS)
      expect(rebuild).toHaveBeenCalledTimes(1)
    })
  }

  it('the first connect of a cold start does not restart a running timer', () => {
    const { rebuild, set } = mount({ state: 'connecting', connection: COLD_START })
    wait(WATCHDOG_MS - 1)
    set('connecting', UP)
    wait(1)
    expect(rebuild).toHaveBeenCalledTimes(1)
  })

  it('a second failure is shown and waits for the ladder', () => {
    const { rebuild, set, settling } = mount({ state: 'error', connection: UP })
    wait(FAST_FIRST_DELAY_MS)
    set('connecting', UP)
    set('error', UP)
    expect(settling()).toBe(false)
    wait(HOST_RETRY_POLICY.baseDelayMs * 0.8 - 1)
    expect(rebuild).toHaveBeenCalledTimes(1)
    wait(HOST_RETRY_POLICY.baseDelayMs * 0.4 + 1)
    expect(rebuild).toHaveBeenCalledTimes(2)
  })
})

describe('useHostAutoRetry with a page that tries again by itself', () => {
  it('leaves the page alone as long as it says something, in error and connecting', () => {
    const { rebuild, set, settling } = mount({ state: 'connecting', connection: UP, retry: 'page' })
    for (let n = 0; n < 20; n += 1) {
      wait(40_000)
      set(n % 2 === 0 ? 'error' : 'connecting', UP, 'page')
      // What the page says is shown at once: it has tried before it speaks.
      expect(settling()).toBe(false)
    }
    expect(rebuild).not.toHaveBeenCalled()
  })

  it('rebuilds a page that went silent, but not with the hub away, and not one nobody looks at', () => {
    const { rebuild, set } = mount({ state: 'error', connection: OFFLINE, retry: 'page' })
    wait(TEN_MINUTES_MS)
    expect(rebuild).not.toHaveBeenCalled()
    set('error', UP, 'page')
    wait(PAGE_SILENT_MS - 1)
    expect(rebuild).not.toHaveBeenCalled()
    setTestAppState('background')
    wait(PAGE_SILENT_MS)
    expect(rebuild).not.toHaveBeenCalled()
    setTestAppState('active')
    wait(PAGE_SILENT_MS)
    expect(rebuild).toHaveBeenCalledTimes(1)
  })

  it('a tap goes to the page, which keeps its last picture', () => {
    const { rebuild, askPage, retryNow } = mount({ state: 'error', connection: UP, retry: 'page' })
    retryNow()
    expect(askPage).toHaveBeenCalledTimes(1)
    expect(rebuild).not.toHaveBeenCalled()
  })

  it('makes no attempt that would end the same, until a person asks', () => {
    const { rebuild, askPage, retryNow } = mount({ state: 'error', connection: UP, retry: 'never' })
    wait(TEN_MINUTES_MS)
    expect(rebuild).not.toHaveBeenCalled()
    expect(askPage).not.toHaveBeenCalled()
    retryNow()
    expect(askPage).toHaveBeenCalledTimes(1)
  })

  it('takes over a page that stopped saying it: a new camera on the other player', () => {
    const { rebuild, set } = mount({ state: 'error', connection: UP, retry: 'never' })
    set('error', UP)
    wait(FAST_FIRST_DELAY_MS)
    expect(rebuild).toHaveBeenCalledTimes(1)
  })
})

describe('a surface that dials and ends by itself (the app’s own picture)', () => {
  function mountOwn(state: PlayerConnectionState, retry?: PlayerRetrier, connection: HostRetryConnection = UP) {
    const rebuild = vi.fn<(byPerson: boolean) => void>()
    const askPage = vi.fn<() => void>()
    const hook = renderHook(
      ({ status, link }: { readonly status: PlayerStatus; readonly link: HostRetryConnection }) =>
        useHostAutoRetry({ deviceId: 7, status, connection: link, rebuild, askPage, dialsItself: true }),
      { initialProps: { status: statusOf({ state, retry }), link: connection } },
    )
    const set = (next: PlayerConnectionState, by?: PlayerRetrier, link: HostRetryConnection = UP): void =>
      hook.rerender({ status: statusOf({ state: next, retry: by }), link })
    const retryNow = (): void => act(() => hook.result.current.retryNow())
    return { rebuild, askPage, set, retryNow }
  }

  it('is asked again after an end that can pass', () => {
    const { rebuild, askPage } = mountOwn('error', 'page')
    wait(FAST_FIRST_DELAY_MS)
    expect(rebuild.mock.calls).toEqual([[false]])
    expect(askPage).not.toHaveBeenCalled()
  })

  it('is left alone while it dials: no watchdog and no silent page', () => {
    const { rebuild } = mountOwn('connecting', 'page')
    wait(TEN_MINUTES_MS)
    expect(rebuild).not.toHaveBeenCalled()
  })

  it('backs off: its own dial between two ends gives no budget back', () => {
    const { rebuild, set } = mountOwn('error', 'page')
    wait(FAST_FIRST_DELAY_MS)
    set('connecting', 'page')
    set('error', 'page')
    wait(FAST_FIRST_DELAY_MS)
    expect(rebuild).toHaveBeenCalledTimes(1)
    wait(HOST_RETRY_POLICY.baseDelayMs * 1.2)
    expect(rebuild).toHaveBeenCalledTimes(2)
  })

  it('is not asked again where nothing tries by itself', () => {
    const { rebuild } = mountOwn('error', 'never')
    wait(TEN_MINUTES_MS)
    expect(rebuild).not.toHaveBeenCalled()
  })

  it('is held while the hub is away, and asked when it is back', () => {
    const { rebuild, set } = mountOwn('error', 'page', OFFLINE)
    wait(TEN_MINUTES_MS)
    expect(rebuild).not.toHaveBeenCalled()
    set('error', 'page', UP)
    wait(FAST_FIRST_DELAY_MS)
    expect(rebuild).toHaveBeenCalledTimes(1)
  })

  it('is asked at once by a person, and the page is not', () => {
    const { rebuild, askPage, retryNow } = mountOwn('error', 'page')
    retryNow()
    expect(rebuild.mock.calls).toEqual([[true]])
    expect(askPage).not.toHaveBeenCalled()
  })
})
