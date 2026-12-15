/**
 * @vitest-environment jsdom
 *
 * `useKitSendTestPush` (host API 10): the host fills in this phone's ids; the app passes kinds and a camera and
 * gets ok / an error string back, and never sees the ids.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sent: unknown[] = []
const foreground = vi.hoisted(() => ({ value: false }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => ({}) }))
vi.mock('../../hooks/use-screen-active.js', () => ({ useAppForeground: () => foreground.value }))
vi.mock('../../store/server-scope.js', () => ({ useActiveServerId: () => 'hub-1' }))
vi.mock('../../notifications/registration/runtime.js', async () => {
  const { create } = await import('zustand')
  return {
    useRegistrationStatus: create(() => ({ hubKey: 'hub-1', state: { kind: 'registered', deviceId: '7' } })),
    syncPushRegistration: vi.fn(),
    getBoundHubClient: () => ({}),
  }
})
vi.mock('../../personal-device/runtime.js', () => ({ registrationDeps: () => ({}) }))
vi.mock('../../personal-device/registration.js', () => ({
  listOwnDevices: async () => ({ kind: 'devices', devices: [], current: { deviceId: 7, installationId: 'inst-secret', name: 'Test phone' } }),
}))
vi.mock('../../data/cap-query.js', () => ({
  capMutateOrThrow: async (_client: unknown, _cap: string, _method: string, input: unknown) => {
    sent.push(input)
    return { status: 'sent' }
  },
}))

const { log } = await import('../../lib/logger.js')
const { useKitPushStatus, useKitSendTestPush, _resetKitPushRefresh } = await import('../kit-push.js')
const { useNotificationsStore } = await import('../../notifications/notifications-store.js')
const { useRegistrationStatus, syncPushRegistration } = await import('../../notifications/registration/runtime.js')

const withQueries = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element =>
  React.createElement(QueryClientProvider, { client: new QueryClient() }, children)

beforeEach(() => {
  sent.length = 0
  foreground.value = false
  _resetKitPushRefresh()
  useNotificationsStore.setState({ permission: 'granted', enabled: true, loaded: true })
})
afterEach(() => cleanup())

describe('useKitSendTestPush', () => {
  it('the host adds deviceId and installationId; the app\'s call and the answer carry neither', async () => {
    const { result } = renderHook(() => useKitSendTestPush())
    expect(result.current.available).toBe(true)
    let answer: unknown
    await act(async () => {
      answer = await result.current.send({ media: ['gif', 'image'], cameraId: 12 })
    })
    expect(sent).toEqual([{ deviceId: 7, installationId: 'inst-secret', mediaKinds: ['image', 'gif'], cameraDeviceId: 12 }])
    expect(answer).toEqual({ ok: true })
    expect(JSON.stringify([answer, Object.keys(result.current)])).not.toMatch(/inst-secret|installationId|deviceId/)
  })

  it('a media kind without a camera is refused before the hub is asked', async () => {
    const { result } = renderHook(() => useKitSendTestPush())
    let answer: unknown
    await act(async () => {
      answer = await result.current.send({ media: ['video'], cameraId: null })
    })
    expect(answer).toMatchObject({ ok: false })
    expect(sent).toEqual([])
  })

  it('is not available while this phone is not registered', () => {
    useRegistrationStatus.setState({ state: { kind: 'not-registered' } })
    const { result } = renderHook(() => useKitSendTestPush())
    expect(result.current.available).toBe(false)
    useRegistrationStatus.setState({ state: { kind: 'registered', deviceId: '7' } })
  })
})

describe('useKitPushStatus', () => {
  it('is unknown until the permission was read, then follows it', () => {
    useNotificationsStore.setState({ permission: 'undetermined', enabled: false, loaded: false })
    const { result } = renderHook(() => useKitPushStatus(), { wrapper: withQueries })
    expect(result.current.state).toBe('unknown')
    expect(result.current.detail).toBeNull()
    act(() => useNotificationsStore.setState({ loaded: true }))
    expect(result.current.state).toBe('not-asked')
  })
})

describe('the foreground refresh', () => {
  it('runs once when the status hook and the test-push hook are mounted together', async () => {
    foreground.value = true
    const refresh = vi.fn(async () => undefined)
    useNotificationsStore.setState({ refresh })
    vi.mocked(syncPushRegistration).mockClear()
    renderHook(
      () => {
        useKitPushStatus()
        useKitSendTestPush()
      },
      { wrapper: withQueries },
    )
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(syncPushRegistration).toHaveBeenCalledTimes(1)
  })

  it('a refresh that rejects is logged as a warning and does not escape', async () => {
    foreground.value = true
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
    const refresh = vi.fn(async () => {
      throw new Error('refresh boom')
    })
    useNotificationsStore.setState({ refresh })
    renderHook(() => useKitPushStatus(), { wrapper: withQueries })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    process.off('unhandledRejection', unhandled)
    expect(warn).toHaveBeenCalledWith('push', 'refresh boom')
    expect(unhandled).not.toHaveBeenCalled()
    warn.mockRestore()
  })
})
