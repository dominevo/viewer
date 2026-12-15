/**
 * @vitest-environment jsdom
 *
 * `useKitSendTestPush` (host API 10): the host fills in this phone's ids; the app passes kinds and a camera and
 * gets ok / an error string back, and never sees the ids.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sent: unknown[] = []
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => ({}) }))
vi.mock('../../hooks/use-screen-active.js', () => ({ useAppForeground: () => false }))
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

const { useKitSendTestPush } = await import('../kit-push.js')
const { useNotificationsStore } = await import('../../notifications/notifications-store.js')
const { useRegistrationStatus } = await import('../../notifications/registration/runtime.js')

beforeEach(() => {
  sent.length = 0
  useNotificationsStore.setState({ permission: 'granted', enabled: true })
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
