/**
 * @vitest-environment jsdom
 *
 * useMediaUrls: the origin is elected per connection epoch, the elected origin
 * reaches the URLs, the bearer follows it, and a failed origin falls back.
 */
import React from 'react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const HUB = 'https://hub.example:4443'
const MEDIA = 'https://media.example:8443'

const h = vi.hoisted(() => ({
  state: 'connected' as string,
  platform: 'ios',
  race: vi.fn(),
  roleCalls: 0,
  /** The election's own query function throws (only the election reads the system here). */
  throwOnSystem: false,
}))

vi.mock('react-native', () => ({ Platform: { get OS() { return h.platform } } }))
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ token: 'tok' }) }))
vi.mock('../../data/use-thumb-auth.js', () => ({ useThumbAuth: () => ({ serverUrl: HUB, bearer: null }) }))
vi.mock('../../connection/ConnectionProvider.js', () => ({
  useConnection: () => ({
    state: h.state,
    controller: {
      getSystem: () => {
        if (h.throwOnSystem) throw new Error('no system')
        return SYSTEM
      },
    },
  }),
}))
const SYSTEM = vi.hoisted(() => ({
        trpcClient: {
          localNetwork: {
            getRoleEndpoints: {
              query: async () => {
                h.roleCalls++
                return { roleId: 'media-library:media', follow: 'publicEndpoint', endpoints: [{ baseUrl: MEDIA, kind: 'public' }] }
              },
            },
          },
        },
}))
vi.mock('../../connection/candidate-probe.js', () => ({ raceCandidates: (...a: unknown[]) => h.race(...a) }))

const { useMediaUrls } = await import('../use-media-urls.js')

function setup() {
  const qc = new QueryClient()
  const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client: qc }, children)
  return renderHook(() => useMediaUrls(), { wrapper })
}

beforeEach(() => {
  h.state = 'connected'
  h.platform = 'ios'
  h.roleCalls = 0
  h.throwOnSystem = false
  h.race.mockReset()
  h.race.mockResolvedValue({ winner: MEDIA, results: [] })
})

describe('useMediaUrls', () => {
  it('the elected origin reaches resolve(); the bearer is judged for it', async () => {
    const { result } = setup()
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(result.current.resolve('/m/1.mp4')).toBe(`${MEDIA}/m/1.mp4`)
    expect(result.current.headers).toEqual({ Authorization: 'Bearer tok' })
  })

  it('answers the connected hub, unsettled, until the election lands', async () => {
    let release: (v: unknown) => void = () => undefined
    h.race.mockReturnValue(new Promise((r) => (release = r)))
    const { result } = setup()
    await waitFor(() => expect(h.race).toHaveBeenCalled())
    expect(result.current.settled).toBe(false)
    expect(result.current.resolve('/p.jpg')).toBe(`${HUB}/p.jpg`)
    await act(async () => release({ winner: MEDIA, results: [] }))
    await waitFor(() => expect(result.current.resolve('/p.jpg')).toBe(`${MEDIA}/p.jpg`))
  })

  it('re-elects on a new connection epoch', async () => {
    const { result, rerender } = setup()
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(h.roleCalls).toBe(1)
    h.state = 'connecting'
    rerender()
    h.state = 'connected'
    rerender()
    await waitFor(() => expect(h.roleCalls).toBe(2))
  })

  it('web: a foreign winner is refused, the page origin stays', async () => {
    h.platform = 'web'
    Object.defineProperty(globalThis, 'location', { value: { origin: HUB, protocol: 'https:' }, configurable: true })
    const { result } = setup()
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(result.current.resolve('/m/1.mp4')).toBe(`${HUB}/m/1.mp4`)
  })

  it('a failed elected origin falls back to the connected hub at once', async () => {
    const { result } = setup()
    await waitFor(() => expect(result.current.resolve('/x')).toBe(`${MEDIA}/x`))
    act(() => result.current.reportOriginFailure())
    expect(result.current.resolve('/x')).toBe(`${HUB}/x`)
  })

  it('an answer whose election was forgotten is not handed out: the connected hub, then a new election', async () => {
    const { clearElectedOrigins } = await import('../../connection/trusted-origins.js')
    const { result, rerender } = setup()
    await waitFor(() => expect(result.current.resolve('/x')).toBe(`${MEDIA}/x`))
    let release: (v: unknown) => void = () => undefined
    h.race.mockReturnValue(new Promise((r) => (release = r)))
    clearElectedOrigins()
    rerender()
    expect(result.current.resolve('/x')).toBe(`${HUB}/x`)
    expect(result.current.headers).toEqual({ Authorization: 'Bearer tok' })
    // The origin is about to change again: not settled until the new election answers.
    expect(result.current.settled).toBe(false)
    await act(async () => release({ winner: MEDIA, results: [] }))
    await waitFor(() => expect(result.current.resolve('/x')).toBe(`${MEDIA}/x`))
    expect(result.current.settled).toBe(true)
    expect(h.roleCalls).toBe(2)
  })

  it('a new election that fails settles on the connected hub, it does not hang', async () => {
    const { clearElectedOrigins } = await import('../../connection/trusted-origins.js')
    const { result, rerender } = setup()
    await waitFor(() => expect(result.current.resolve('/x')).toBe(`${MEDIA}/x`))
    h.race.mockRejectedValue(new Error('unreachable'))
    clearElectedOrigins()
    rerender()
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(result.current.resolve('/x')).toBe(`${HUB}/x`)
  })

  it('a new election that cannot even be asked settles on the connected hub too', async () => {
    const { clearElectedOrigins } = await import('../../connection/trusted-origins.js')
    const { result, rerender } = setup()
    await waitFor(() => expect(result.current.resolve('/x')).toBe(`${MEDIA}/x`))
    h.throwOnSystem = true
    clearElectedOrigins()
    rerender()
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(result.current.resolve('/x')).toBe(`${HUB}/x`)
  })
})
