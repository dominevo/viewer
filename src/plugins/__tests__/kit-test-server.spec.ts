/**
 * @vitest-environment jsdom
 *
 * Host API 18 (planning#1292): `serverId` on the test push and the test call routes to THAT saved server, with that
 * server's own stored session — never the active client — and `useKitTestTargets` lists only the servers this phone
 * is registered on.
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface Wire {
  readonly baseUrl: string
  readonly procedure: string
  readonly bearer: string | undefined
  readonly input: unknown
}
const wire: Wire[] = []
const active: unknown[] = []
const store = vi.hoisted(() => ({
  servers: [
    { id: 'hub-1', label: 'Home', serverUrl: 'https://home.example.com' },
    { id: 'hub-2', label: 'Cabin', name: 'Cabin hub', serverUrl: 'https://cabin.example.com' },
    { id: 'hub-3', label: 'Office', serverUrl: 'https://office.example.com' },
  ],
  tokens: new Map<string, string>([['hub-2', 'tok-cabin']]),
  registered: new Map<string, number>([['hub-1', 7], ['hub-2', 21]]),
  reply: (): unknown => ({ status: 'sent' }),
}))

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => ({}) }))
vi.mock('../../hooks/use-screen-active.js', () => ({ useAppForeground: () => false }))
vi.mock('../../store/server-scope.js', () => ({ useActiveServerId: () => 'hub-1' }))
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ servers: store.servers }) }))
vi.mock('../../notifications/registration/runtime.js', async () => {
  const { create } = await import('zustand')
  return {
    useRegistrationStatus: create(() => ({ hubKey: 'hub-1', state: { kind: 'registered', deviceId: '7' } })),
    syncPushRegistration: vi.fn(),
    getBoundHubClient: () => ({}),
    getBoundHubServerId: () => 'hub-1',
    personalDeviceIdAtHub: async (key: string) => store.registered.get(key) ?? null,
    personalInstallationId: async () => 'inst-secret',
    registeredHubKeys: async () => [...store.registered.keys()],
    savedHubStore: () => ({
      getServers: async () => store.servers,
      getToken: async (id: string) => store.tokens.get(id) ?? null,
      getRefreshToken: async () => null,
      setSession: async () => undefined,
    }),
  }
})
vi.mock('../../personal-device/runtime.js', () => ({ registrationDeps: () => ({}) }))
vi.mock('../../personal-device/registration.js', () => ({
  listOwnDevices: async () => ({ kind: 'devices', devices: [], current: { deviceId: 7, installationId: 'inst-secret', name: 'Phone' } }),
}))
vi.mock('../../data/cap-query.js', () => ({
  capMutateOrThrow: async (_client: unknown, _cap: string, _method: string, input: unknown) => {
    active.push(input)
    return { status: 'sent' }
  },
}))
vi.mock('../../auth/hub-auth-wire.js', () => ({
  postTrpcMutation: async (opts: Wire & { readonly timeoutMs: number }) => {
    wire.push({ baseUrl: opts.baseUrl, procedure: opts.procedure, bearer: opts.bearer, input: opts.input })
    return { status: 'ok', data: store.reply() }
  },
}))

const { useKitSendTestPush } = await import('../kit-push.js')
const { useKitSendTestCall } = await import('../kit-test-call.js')
const { useKitTestTargets } = await import('../kit-test-targets.js')

const withQueries = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element =>
  React.createElement(QueryClientProvider, { client: new QueryClient() }, children)

beforeEach(() => {
  wire.length = 0
  active.length = 0
  store.reply = () => ({ status: 'sent' })
})
afterEach(() => cleanup())

describe('useKitSendTestPush serverId', () => {
  it('routes to the named saved server: its url, its own token, its own device id; the active client is not used', async () => {
    const { result } = renderHook(() => useKitSendTestPush(), { wrapper: withQueries })
    let answer: unknown
    await act(async () => {
      answer = await result.current.send({ media: [], cameraId: null, serverId: 'hub-2' })
    })
    expect(answer).toEqual({ ok: true })
    expect(wire).toEqual([{ baseUrl: 'https://cabin.example.com', procedure: 'personalDeviceApp.sendSelfTestPush', bearer: 'tok-cabin', input: { deviceId: 21, installationId: 'inst-secret' } }])
    expect(active).toEqual([])
  })

  it('a serverId that is not saved fails typed and calls nothing, not even the active hub', async () => {
    const { result } = renderHook(() => useKitSendTestPush(), { wrapper: withQueries })
    let answer: unknown
    await act(async () => {
      answer = await result.current.send({ media: [], cameraId: null, serverId: 'hub-nope' })
    })
    expect(answer).toMatchObject({ ok: false })
    expect(wire).toEqual([])
    expect(active).toEqual([])
  })

  it('a saved server where this phone is not registered fails typed and calls nothing', async () => {
    store.tokens.set('hub-3', 'tok-office')
    const { result } = renderHook(() => useKitSendTestPush(), { wrapper: withQueries })
    let answer: unknown
    await act(async () => {
      answer = await result.current.send({ media: [], cameraId: null, serverId: 'hub-3' })
    })
    expect(answer).toMatchObject({ ok: false })
    expect(wire).toEqual([])
    expect(active).toEqual([])
  })

  it('without serverId the active client is used, unchanged', async () => {
    const { result } = renderHook(() => useKitSendTestPush(), { wrapper: withQueries })
    await act(async () => {
      await result.current.send({ media: [], cameraId: null })
    })
    expect(active).toEqual([{ deviceId: 7, installationId: 'inst-secret' }])
    expect(wire).toEqual([])
  })

  it('the active server\'s own id is the active client too', async () => {
    const { result } = renderHook(() => useKitSendTestPush(), { wrapper: withQueries })
    await act(async () => {
      await result.current.send({ media: [], cameraId: null, serverId: 'hub-1' })
    })
    expect(active).toHaveLength(1)
    expect(wire).toEqual([])
  })
})

describe('useKitSendTestCall serverId', () => {
  it('routes to the named saved server and keeps the answer shape', async () => {
    store.reply = () => ({ status: 'sent', callId: 'c1', cameraId: 4, ringSeconds: 30 })
    const { result } = renderHook(() => useKitSendTestCall(), { wrapper: withQueries })
    let answer: unknown
    await act(async () => {
      answer = await result.current.send({ cameraId: 4, serverId: 'hub-2' })
    })
    expect(answer).toEqual({ status: 'sent', callId: 'c1', cameraId: 4, ringSeconds: 30 })
    expect(wire).toEqual([{ baseUrl: 'https://cabin.example.com', procedure: 'personalDeviceApp.sendSelfTestCall', bearer: 'tok-cabin', input: { cameraId: 4, deviceId: 21, installationId: 'inst-secret' } }])
    expect(active).toEqual([])
  })

  it('an unknown serverId is failed, with no call', async () => {
    const { result } = renderHook(() => useKitSendTestCall(), { wrapper: withQueries })
    let answer: unknown
    await act(async () => {
      answer = await result.current.send({ serverId: 'hub-nope' })
    })
    expect(answer).toMatchObject({ status: 'failed' })
    expect(wire).toEqual([])
    expect(active).toEqual([])
  })

  it('without serverId the active client is used, and serverId never reaches the hub', async () => {
    const { result } = renderHook(() => useKitSendTestCall(), { wrapper: withQueries })
    await act(async () => {
      await result.current.send({ cameraId: 4 })
    })
    expect(active).toEqual([{ cameraId: 4, deviceId: 7, installationId: 'inst-secret' }])
  })
})

describe('useKitTestTargets', () => {
  it('lists the saved servers this phone is registered on, named, with the active one marked; the unregistered one is absent', async () => {
    const { result } = renderHook(() => useKitTestTargets())
    await waitFor(() => expect(result.current).toHaveLength(2))
    expect(result.current).toEqual([
      { serverId: 'hub-1', name: 'Home', active: true },
      { serverId: 'hub-2', name: 'Cabin hub', active: false },
    ])
  })
})
