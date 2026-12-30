/**
 * @vitest-environment jsdom
 *
 * The registration pass runs once per foreground at the app root: native only, connected only, debounced.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'

const h = vi.hoisted(() => ({ os: 'ios', state: 'connected', foreground: true, hub: 'hub-a' as string | null, bound: 'hub-a' as string | null, sync: vi.fn(async (): Promise<{ kind: string }> => ({ kind: 'not-registered' })) }))
vi.mock('react-native', () => ({ Platform: { get OS() { return h.os } } }))
vi.mock('../../../connection/ConnectionProvider.js', () => ({ useConnection: () => ({ state: h.state }) }))
vi.mock('../../../hooks/use-screen-active.js', () => ({ useAppForeground: () => h.foreground }))
vi.mock('../../../store/server-scope.js', () => ({ useActiveServerId: () => h.hub }))
vi.mock('../../../store/device-settings-store.js', async () => {
  const { create } = await import('zustand')
  return { useDeviceSettingsStore: create(() => ({ hydrated: false, settings: { liveProtocol: 'webrtc' } })) }
})
vi.mock('../runtime.js', () => ({ syncPushRegistration: h.sync, getBoundHubServerId: () => h.bound }))

import { FOREGROUND_REGISTRATION_MIN_GAP_MS, FOREGROUND_REGISTRATION_RETRY_GAP_MS, useForegroundRegistration } from '../use-foreground-registration.js'
import { useDeviceSettingsStore } from '../../../store/device-settings-store.js'

const choose = (liveProtocol: 'hub' | 'webrtc', hydrated = true): void =>
  act(() => useDeviceSettingsStore.setState((s) => ({ hydrated, settings: { ...s.settings, liveProtocol } })))

beforeEach(() => {
  choose('webrtc', false)
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-16T10:00:00Z'))
  Object.assign(h, { os: 'ios', state: 'connected', foreground: true, hub: 'hub-a', bound: 'hub-a' })
  h.sync.mockReset()
  h.sync.mockResolvedValue({ kind: 'not-registered' })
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
    h.bound = 'hub-b'
    rerender()
    expect(h.sync).toHaveBeenCalledTimes(2)
    h.foreground = false
    rerender()
    vi.setSystemTime(Date.now() + FOREGROUND_REGISTRATION_MIN_GAP_MS + 1)
    h.foreground = true
    rerender()
    expect(h.sync).toHaveBeenCalledTimes(3)
  })

  it('does not run, nor stamp the debounce, while no hub is bound; runs when the bind lands', () => {
    h.bound = null
    const { rerender } = renderHook(() => useForegroundRegistration())
    expect(h.sync).not.toHaveBeenCalled()
    h.bound = 'hub-a'
    h.state = 'connecting'
    rerender()
    h.state = 'connected'
    rerender()
    expect(h.sync).toHaveBeenCalledTimes(1)
  })

  it('retries a failed pass after the short gap, not before', async () => {
    h.sync.mockResolvedValue({ kind: 'failed' })
    const { rerender } = renderHook(() => useForegroundRegistration())
    await act(async () => {})
    expect(h.sync).toHaveBeenCalledTimes(1)
    h.foreground = false
    rerender()
    h.foreground = true
    rerender()
    expect(h.sync).toHaveBeenCalledTimes(1)
    h.foreground = false
    rerender()
    vi.setSystemTime(Date.now() + FOREGROUND_REGISTRATION_RETRY_GAP_MS + 1)
    h.foreground = true
    rerender()
    expect(h.sync).toHaveBeenCalledTimes(2)
  })

  it('runs again at once when the person chooses another live protocol, once for each choice', () => {
    renderHook(() => useForegroundRegistration())
    choose('webrtc')
    expect(h.sync).toHaveBeenCalledTimes(1)
    choose('hub')
    choose('hub')
    expect(h.sync).toHaveBeenCalledTimes(2)
    expect(h.sync).toHaveBeenLastCalledWith(true)
    choose('webrtc')
    expect(h.sync).toHaveBeenCalledTimes(3)
  })

  it('takes the choice read from the disk for no change, whichever it is', () => {
    const { rerender } = renderHook(() => useForegroundRegistration())
    choose('hub')
    rerender()
    expect(h.sync).toHaveBeenCalledTimes(1)
    expect(h.sync).toHaveBeenLastCalledWith(false)
  })

  it('a choice made without a connection is told when there is one', () => {
    choose('webrtc')
    const { rerender } = renderHook(() => useForegroundRegistration())
    h.state = 'connecting'
    rerender()
    choose('hub')
    expect(h.sync).toHaveBeenCalledTimes(1)
    h.state = 'connected'
    rerender()
    expect(h.sync).toHaveBeenCalledTimes(2)
  })
})
