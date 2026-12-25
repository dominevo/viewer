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

import { FAST_FIRST_DELAY_MS, HOST_RETRY_POLICY } from '../host-retry-schedule.js'
import type { PlayerConnectionState } from '../live-view-types.js'
import { useHostAutoRetry, type HostRetryConnection } from '../use-host-auto-retry.js'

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
}

function mount(initialProps: LoopProps) {
  const rebuild = vi.fn<() => void>()
  const hook = renderHook((p: LoopProps) => useHostAutoRetry({ deviceId: 7, ...p, rebuild }), { initialProps })
  const set = (state: PlayerConnectionState, connection: HostRetryConnection): void =>
    hook.rerender({ state, connection })
  const settling = (): boolean => hook.result.current.settling
  const retryNow = (): void => act(() => hook.result.current.retryNow())
  return { rebuild, set, settling, retryNow }
}

const wait = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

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
