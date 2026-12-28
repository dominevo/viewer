/**
 * @vitest-environment jsdom
 *
 * `useKitSendTestPush` (host API 10): the host fills in this phone's ids; the app passes kinds and a camera and
 * gets ok / an error string back, and never sees the ids.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { TRPCClientError } from '@trpc/client'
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
    getBoundHubServerId: () => 'hub-1',
    personalDeviceIdAtHub: async () => null,
    personalInstallationId: async () => 'inst-secret',
    savedHubStore: () => ({}),
  }
})
vi.mock('../../personal-device/runtime.js', () => ({ registrationDeps: () => ({}) }))
vi.mock('../../personal-device/registration.js', () => ({
  listOwnDevices: async () => ({ kind: 'devices', devices: [], current: { deviceId: 7, installationId: 'inst-secret', name: 'Test phone' } }),
}))
const hub = vi.hoisted(() => ({ answer: (): unknown => ({ status: 'sent' }) as unknown, methods: [] as string[] }))
vi.mock('../../data/cap-query.js', () => ({
  capMutateOrThrow: async (_client: unknown, _cap: string, method: string, input: unknown) => {
    sent.push(input)
    hub.methods.push(method)
    return hub.answer()
  },
}))

const { log } = await import('../../lib/logger.js')
const { useKitSendTestCall } = await import('../kit-test-call.js')
const { useKitPushStatus, useKitSendTestPush, _resetKitPushRefresh } = await import('../kit-push.js')
const { useNotificationsStore } = await import('../../notifications/notifications-store.js')
const { useRegistrationStatus, syncPushRegistration } = await import('../../notifications/registration/runtime.js')
const { useAppStore } = await import('../../apps/app-store.js')
const { KitFrameContext } = await import('../kit-frame.js')
const { resetRouterStub, routerCalls } = await import('../../testing/native-stubs/expo-router.js')

const withQueries = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element =>
  React.createElement(QueryClientProvider, { client: new QueryClient() }, children)

beforeEach(() => {
  sent.length = 0
  hub.methods.length = 0
  hub.answer = () => ({ status: 'sent' })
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

describe('useKitSendTestPush groupId (host API 20)', () => {
  it('forwards the bucket to the hub, with or without media', async () => {
    const { result } = renderHook(() => useKitSendTestPush())
    await act(async () => {
      await result.current.send({ media: [], cameraId: null, groupId: 'group-9' })
      await result.current.send({ media: ['image'], cameraId: 3, groupId: 'group-9' })
      await result.current.send({ media: [], cameraId: null })
    })
    expect(sent).toEqual([
      { deviceId: 7, installationId: 'inst-secret', groupId: 'group-9' },
      { deviceId: 7, installationId: 'inst-secret', groupId: 'group-9', mediaKinds: ['image'], cameraDeviceId: 3 },
      { deviceId: 7, installationId: 'inst-secret' },
    ])
  })

  it('a bucket the person cannot see is a typed failure, not a throw', async () => {
    hub.answer = () => {
      // The shape the tRPC client really throws: the domain code travels at `data.i18n.code` (HTTP 500).
      throw new TRPCClientError('refused', {
        result: { error: { message: 'refused', code: -32603, data: { code: 'INTERNAL_SERVER_ERROR', httpStatus: 500, i18n: { code: 'personal-device.group-not-found' } } } },
      })
    }
    const { result } = renderHook(() => useKitSendTestPush())
    let answer: unknown
    await act(async () => {
      answer = await result.current.send({ media: [], cameraId: null, groupId: 'gone' })
    })
    expect(answer).toMatchObject({ ok: false, reason: 'group-not-found' })
  })

  it('any other failure has no reason', async () => {
    hub.answer = () => {
      throw new Error('boom')
    }
    const { result } = renderHook(() => useKitSendTestPush())
    let answer: unknown
    await act(async () => {
      answer = await result.current.send({ media: [], cameraId: null, groupId: 'b' })
    })
    expect(answer).toMatchObject({ ok: false })
    expect(answer).not.toHaveProperty('reason')
  })
})

describe('useKitSendTestCall (host API 17)', () => {
  const sendCall = async (input: Parameters<ReturnType<typeof useKitSendTestCall>['send']>[0]): Promise<unknown> => {
    const { result } = renderHook(() => useKitSendTestCall())
    let answer: unknown
    await act(async () => {
      answer = await result.current.send(input)
    })
    return answer
  }

  it('the host adds the ids and forwards every field to sendSelfTestCall', async () => {
    hub.answer = () => ({ status: 'sent', callId: 'c1', cameraId: 4, ringSeconds: 30, end: { kind: 'withdrawn', afterSeconds: 10 } })
    const answer = await sendCall({ cameraId: 4, delaySeconds: 5, ringSeconds: 30, end: { kind: 'withdrawn', afterSeconds: 10 } })
    expect(hub.methods).toEqual(['sendSelfTestCall'])
    expect(sent).toEqual([{ deviceId: 7, installationId: 'inst-secret', cameraId: 4, delaySeconds: 5, ringSeconds: 30, end: { kind: 'withdrawn', afterSeconds: 10 } }])
    expect(answer).toEqual({ status: 'sent', callId: 'c1', cameraId: 4, ringSeconds: 30, end: { kind: 'withdrawn', afterSeconds: 10 } })
    expect(JSON.stringify(answer)).not.toMatch(/inst-secret|installationId/)
  })

  it('an empty input sends only the phone', async () => {
    await sendCall({})
    expect(sent).toEqual([{ deviceId: 7, installationId: 'inst-secret' }])
  })

  it('maps scheduled', async () => {
    hub.answer = () => ({ status: 'scheduled', callId: 'c2', cameraId: 4, ringSeconds: 20, startsAtMs: 1234 })
    expect(await sendCall({ delaySeconds: 10 })).toEqual({ status: 'scheduled', callId: 'c2', cameraId: 4, ringSeconds: 20, startsAtMs: 1234 })
  })

  it('maps refused with its reason, retryAfter, detail and a localized error', async () => {
    hub.answer = () => ({ status: 'refused', reason: 'rate-limited', retryAfter: 12 })
    expect(await sendCall({})).toMatchObject({ status: 'refused', reason: 'rate-limited', retryAfter: 12, error: expect.any(String) })
    hub.answer = () => ({ status: 'refused', reason: 'not-ringable', detail: 'token-expired' })
    const answer = await sendCall({})
    expect(answer).toMatchObject({ status: 'refused', reason: 'not-ringable', detail: 'token-expired' })
    expect(answer).not.toHaveProperty('retryAfter')
  })

  it('a transport failure is a failed answer, never a throw', async () => {
    hub.answer = () => {
      throw new Error('socket closed')
    }
    expect(await sendCall({})).toMatchObject({ status: 'failed', error: expect.any(String) })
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

describe('requestPermission, from an app drawn over the Viewer', () => {
  let visible = true
  const inFrame = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => withQueries({ children: React.createElement(KitFrameContext.Provider, { value: { appId: 'notifications', visible } }, children) })
  beforeEach(() => {
    visible = true
    resetRouterStub()
    useAppStore.setState({ active: { appId: 'notifications' }, viewerVisit: null })
    useNotificationsStore.setState({ permission: 'undetermined', enabled: false, loaded: true })
  })

  it('the app steps aside for the permission screen', () => {
    const { result } = renderHook(() => useKitPushStatus(), { wrapper: inFrame })
    act(() => result.current.requestPermission())
    expect(routerCalls().map((c) => [c.kind, c.target])).toEqual([['push', '/notifications-permission']])
    expect(useAppStore.getState().viewerVisit?.appId).toBe('notifications')
  })

  it('an app that is not on screen opens nothing, also with a function it kept from when it was', () => {
    const { result, rerender } = renderHook(() => useKitPushStatus(), { wrapper: inFrame })
    const kept = result.current.requestPermission
    visible = false
    rerender()
    act(() => kept())
    act(() => result.current.requestPermission())
    expect(routerCalls()).toEqual([])
    expect(useAppStore.getState().viewerVisit).toBeNull()
  })
})
