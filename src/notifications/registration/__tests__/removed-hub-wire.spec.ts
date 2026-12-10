import { describe, expect, it, vi } from 'vitest'
import { createRemovedHubSession } from '../removed-hub-wire.js'

const ok = (data: unknown): Response => new Response(JSON.stringify({ result: { data: { json: data } } }), { status: 200 })
const refused = (status: number, message: string): Response =>
  new Response(JSON.stringify({ error: { json: { message } } }), { status })

describe('removed hub wire session', () => {
  it('revokes with the held bearer on the hub path', async () => {
    const fetchFn = vi.fn(async () => ok(true))
    const session = createRemovedHubSession({
      held: { serverUrl: 'https://b.example.com/', token: 'tok-b', refreshToken: null },
      fetchFn,
      onRenewed: async () => undefined,
    })
    expect(await session.hub.unregisterPush(22)).toEqual({ ok: true, value: true })
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://b.example.com/trpc/personalDeviceApp.unregisterPush')
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer tok-b')
  })

  it('a registration already gone is revoked; an unreachable hub is not', async () => {
    const gone = createRemovedHubSession({
      held: { serverUrl: 'https://b', token: 't', refreshToken: null },
      fetchFn: async () => refused(400, 'personal-device.push-not-registered'),
      onRenewed: async () => undefined,
    })
    expect((await gone.hub.unregisterPush(1)).ok).toBe(true)
    const down = createRemovedHubSession({
      held: { serverUrl: 'https://b', token: 't', refreshToken: null },
      fetchFn: async () => {
        throw new Error('offline')
      },
      onRenewed: async () => undefined,
    })
    expect(await down.removeDevice(1)).toEqual({ ok: false, reason: 'unreachable' })
  })

  it('renews an expired access token once with the held refresh token and reports it', async () => {
    const seen: string[] = []
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('auth.refreshSession')) return ok({ token: 'tok-2', refreshToken: 'ref-2' })
      seen.push(new Headers(init?.headers).get('authorization') ?? '')
      return seen.length === 1 ? refused(401, 'expired') : ok(true)
    })
    const renewed: string[] = []
    const session = createRemovedHubSession({
      held: { serverUrl: 'https://b', token: 'tok-1', refreshToken: 'ref-1' },
      fetchFn,
      onRenewed: async (held) => void renewed.push(`${held.token}/${held.refreshToken}`),
    })
    expect((await session.removeDevice(5)).ok).toBe(true)
    expect(seen).toEqual(['Bearer tok-1', 'Bearer tok-2'])
    expect(renewed).toEqual(['tok-2/ref-2'])
  })

  it('sends each call with the verb and url of its cap kind', async () => {
    const calls: Array<[string, string]> = []
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([init?.method ?? '', url])
      return ok({ relayBaseUrl: 'https://relay', hubId: 'h' })
    })
    const session = createRemovedHubSession({
      held: { serverUrl: 'https://b.example.com', token: 't', refreshToken: null },
      fetchFn,
      onRenewed: async () => undefined,
    })
    await session.hub.getPushRelayInfo()
    await session.hub.unregisterPush(7)
    await session.removeDevice(7)
    const input = encodeURIComponent(JSON.stringify({ json: {} }))
    expect(calls).toEqual([
      ['GET', `https://b.example.com/trpc/personalDeviceApp.getPushRelayInfo?input=${input}`],
      ['POST', 'https://b.example.com/trpc/personalDeviceApp.unregisterPush'],
      ['POST', 'https://b.example.com/trpc/personalDeviceApp.unregister'],
    ])
  })
})
