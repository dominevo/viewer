/**
 * @vitest-environment jsdom
 *
 * The registration pass runs once per foreground at the app root: native only, connected only, debounced.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook } from '@testing-library/react'

const h = vi.hoisted(() => ({ os: 'ios', state: 'connected', foreground: true, hub: 'hub-a' as string | null, sync: vi.fn(async () => ({ kind: 'not-registered' })) }))
vi.mock('react-native', () => ({ Platform: { get OS() { return h.os } } }))
vi.mock('../../../connection/ConnectionProvider.js', () => ({ useConnection: () => ({ state: h.state }) }))
vi.mock('../../../hooks/use-screen-active.js', () => ({ useAppForeground: () => h.foreground }))
vi.mock('../../../store/server-scope.js', () => ({ useActiveServerId: () => h.hub }))
vi.mock('../runtime.js', () => ({ syncPushRegistration: h.sync }))

import { FOREGROUND_REGISTRATION_MIN_GAP_MS, useForegroundRegistration } from '../use-foreground-registration.js'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-16T10:00:00Z'))
  Object.assign(h, { os: 'ios', state: 'connected', foreground: true, hub: 'hub-a' })
  h.sync.mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('useForegroundRegistration', () => {
  it('runs the pass when connected on a native foreground', () => {
    renderHook(() => useForegroundRegistration())
    expect(h.sync).toHaveBeenCalledTimes(1)
  })

  it('never runs on web', () => {
    h.os = 'web'
    renderHook(() => useForegroundRegistration())
    expect(h.sync).not.toHaveBeenCalled()
  })

  it('does not run while disconnected, or in the background, or with no hub; runs once it connects', () => {
    h.state = 'connecting'
    const { rerender } = renderHook(() => useForegroundRegistration())
    h.foreground = false
    rerender()
    h.foreground = true
    h.hub = null
    rerender()
    expect(h.sync).not.toHaveBeenCalled()
    h.hub = 'hub-a'
    h.state = 'connected'
    rerender()
    expect(h.sync).toHaveBeenCalledTimes(1)
  })

  it('is debounced across foregrounds, and runs again after the gap or for another hub', () => {
    const { rerender } = renderHook(() => useForegroundRegistration())
    h.foreground = false
    rerender()
    h.foreground = true
    rerender()
    expect(h.sync).toHaveBeenCalledTimes(1)
    h.hub = 'hub-b'
    rerender()
    expect(h.sync).toHaveBeenCalledTimes(2)
    h.foreground = false
    rerender()
    vi.setSystemTime(Date.now() + FOREGROUND_REGISTRATION_MIN_GAP_MS + 1)
    h.foreground = true
    rerender()
    expect(h.sync).toHaveBeenCalledTimes(3)
  })
})
