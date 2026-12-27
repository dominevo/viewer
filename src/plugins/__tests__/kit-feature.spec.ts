/**
 * @vitest-environment jsdom
 *
 * `useKitFeature` never turns "the hub has not said" into "no": pending and unavailable are their own states (D315).
 */
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { parseUserScope, type UserScope } from '../../hooks/user-scope.js'
import { featureStateOf } from '../kit-feature-model.js'
import { useKitFeature, useKitFeatureRetry } from '../kit-feature.js'

const ctl = vi.hoisted(() => ({
  state: 'connected' as string,
  refetch: vi.fn(),
  me: { data: undefined, isError: false, fetchStatus: 'fetching' } as {
    data: { isAdmin: boolean; scope: UserScope | { role: string; features: string[] } | null } | undefined
    isError: boolean
    fetchStatus: string
  },
}))
vi.mock('../../data/use-me.js', () => ({ useMe: () => ({ ...ctl.me, refetch: ctl.refetch }) }))
vi.mock('../../connection/ConnectionProvider.js', () => ({ useConnection: () => ({ state: ctl.state }) }))

afterEach(() => {
  cleanup()
  ctl.state = 'connected'
  ctl.me = { data: undefined, isError: false, fetchStatus: 'fetching' }
  ctl.refetch.mockClear()
})

describe('featureStateOf', () => {
  const none = { hasData: false, isError: false, paused: false, disconnected: false, granted: [] }
  it('is pending until the hub answered, unavailable when the read failed or waits for the network', () => {
    expect(featureStateOf(none, 'calendars.edit')).toBe('pending')
    expect(featureStateOf({ ...none, isError: true }, 'calendars.edit')).toBe('unavailable')
    expect(featureStateOf({ ...none, paused: true }, 'calendars.edit')).toBe('unavailable')
    expect(featureStateOf({ ...none, disconnected: true }, 'calendars.edit')).toBe('unavailable')
  })
  it('is granted or denied only from an answer, and an answer wins over a later error', () => {
    expect(featureStateOf({ hasData: true, isError: false, paused: false, disconnected: false, granted: ['calendars.edit'] }, 'calendars.edit')).toBe('granted')
    expect(featureStateOf({ hasData: true, isError: true, paused: true, disconnected: true, granted: [] }, 'calendars.edit')).toBe('denied')
  })
})

describe('useKitFeature', () => {
  it('walks pending -> unavailable -> granted/denied with the session', () => {
    const view = renderHook(() => useKitFeature('calendars.edit'))
    expect(view.result.current).toBe('pending')
    ctl.me = { data: undefined, isError: true, fetchStatus: 'idle' }
    view.rerender()
    expect(view.result.current).toBe('unavailable')
    ctl.me = { data: { isAdmin: false, scope: { role: 'viewer', features: ['calendars.edit'] } }, isError: false, fetchStatus: 'idle' }
    view.rerender()
    expect(view.result.current).toBe('granted')
    ctl.me = { data: { isAdmin: false, scope: { role: 'viewer', features: ['calendars.view'] } }, isError: false, fetchStatus: 'idle' }
    view.rerender()
    expect(view.result.current).toBe('denied')
  })

  it('an admin holds every feature, one newer than the build included', () => {
    ctl.me = { data: { isAdmin: true, scope: null }, isError: false, fetchStatus: 'idle' }
    expect(renderHook(() => useKitFeature('calendars.edit')).result.current).toBe('granted')
    expect(renderHook(() => useKitFeature('newer.feature')).result.current).toBe('granted')
  })

  it('for a person the hub decides also about an id the build does not know', () => {
    const scope = parseUserScope({
      isAdmin: false, role: 'grants', features: ['app:calendar', 'newer.feature'], allDevicesViewable: true, viewableDeviceCount: 0,
      device: { view: { all: true, deviceCount: 0 }, create: { all: false, deviceCount: 0 }, delete: { all: false, deviceCount: 0 } },
    })
    expect(scope).not.toBeNull()
    ctl.me = { data: { isAdmin: false, scope }, isError: false, fetchStatus: 'idle' }
    expect(renderHook(() => useKitFeature('newer.feature')).result.current).toBe('granted')
    expect(renderHook(() => useKitFeature('other.feature')).result.current).toBe('denied')
    expect(renderHook(() => useKitFeature('app:calendar')).result.current).toBe('denied')
  })

  it('a hub that is disconnected with nothing cached is unavailable, not pending for ever, and the answer comes back on reconnect', () => {
    ctl.state = 'connecting'
    const view = renderHook(() => useKitFeature('calendars.edit'))
    expect(view.result.current).toBe('pending')
    ctl.state = 'disconnected'
    view.rerender()
    expect(view.result.current).toBe('unavailable')
    ctl.state = 'connecting'
    view.rerender()
    expect(view.result.current).toBe('pending')
    ctl.me = { data: { isAdmin: false, scope: { role: 'viewer', features: ['calendars.edit'] } }, isError: false, fetchStatus: 'idle' }
    ctl.state = 'connected'
    view.rerender()
    expect(view.result.current).toBe('granted')
  })

  it('an answer read before a disconnect stays as it was', () => {
    ctl.me = { data: { isAdmin: false, scope: { role: 'viewer', features: ['calendars.edit'] } }, isError: false, fetchStatus: 'paused' }
    ctl.state = 'disconnected'
    expect(renderHook(() => useKitFeature('calendars.edit')).result.current).toBe('granted')
  })
})

describe('useKitFeatureRetry', () => {
  it('asks auth.me again, and hands out one function while nothing changes', () => {
    ctl.me = { data: undefined, isError: true, fetchStatus: 'idle' }
    const view = renderHook(() => useKitFeatureRetry())
    const first = view.result.current
    view.rerender()
    expect(view.result.current).toBe(first)
    first()
    expect(ctl.refetch).toHaveBeenCalledWith({ cancelRefetch: false })
    ctl.refetch.mockClear()
    ctl.state = 'disconnected'
    view.rerender()
    view.result.current()
    expect(ctl.refetch).not.toHaveBeenCalled()
  })
})
