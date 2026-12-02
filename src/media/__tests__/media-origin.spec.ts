import { describe, expect, it, vi } from 'vitest'
import { absoluteMediaPath } from '../../data/event-media-url.js'
import type { CandidateRaceOutcome } from '../../connection/candidate-probe.js'
import { fetchRoleEndpoints, MEDIA_ROLE_DEADLINE_MS, MEDIA_ROLE_ID, resolveMediaOrigin, type MediaOriginDeps } from '../media-origin.js'
import { buildMediaUrls, videoPlaybackSupported } from '../media-urls.js'

const HUB = 'https://hub.example:4443'
const MEDIA = 'https://media.example:8443'

function deps(over: Partial<MediaOriginDeps>): MediaOriginDeps {
  return {
    fetchRole: async () => ({ follow: 'connection', baseUrls: [] }),
    race: async () => ({ winner: null, results: [] }),
    pageProtocol: null,
    ...over,
  }
}
const won = (winner: string | null): CandidateRaceOutcome => ({ winner, results: [] })

describe('resolveMediaOrigin', () => {
  it('asks for the media role', async () => {
    const fetchRole = vi.fn(async () => ({ follow: 'connection', baseUrls: [] }))
    await resolveMediaOrigin(HUB, deps({ fetchRole }))
    expect(fetchRole).toHaveBeenCalledWith(MEDIA_ROLE_ID)
  })

  it('no endpoints: the connected server, and nothing is raced', async () => {
    const race = vi.fn(async () => won(MEDIA))
    expect(await resolveMediaOrigin(HUB, deps({ race }))).toEqual({ url: HUB, reason: 'role-empty' })
    expect(race).not.toHaveBeenCalled()
  })

  it('a failed call (older hub) is today behaviour', async () => {
    const fetchRole = async (): Promise<never> => {
      throw new Error('No procedure found')
    }
    expect(await resolveMediaOrigin(HUB, deps({ fetchRole }))).toEqual({ url: HUB, reason: 'role-failed' })
  })

  it('the race winner is the media origin, with the server as the last candidate', async () => {
    const race = vi.fn(async (_urls: readonly string[], _t: number) => won(MEDIA))
    const out = await resolveMediaOrigin(HUB, deps({ fetchRole: async () => ({ follow: 'publicEndpoint', baseUrls: [MEDIA] }), race }))
    expect(out).toEqual({ url: MEDIA, reason: 'race-winner' })
    expect(race.mock.calls[0]?.[0]).toEqual([MEDIA, HUB])
  })

  it('every candidate failing falls back to the server', async () => {
    const out = await resolveMediaOrigin(HUB, deps({ fetchRole: async () => ({ follow: 'internal', baseUrls: [MEDIA] }), race: async () => won(null) }))
    expect(out).toEqual({ url: HUB, reason: 'race-failed' })
  })

  it('a throwing race falls back to the server', async () => {
    const race = async (): Promise<never> => {
      throw new Error('boom')
    }
    const out = await resolveMediaOrigin(HUB, deps({ fetchRole: async () => ({ follow: 'internal', baseUrls: [MEDIA] }), race }))
    expect(out.url).toBe(HUB)
  })

  it('an https page never races a plain-http endpoint', async () => {
    const race = vi.fn(async () => won(HUB))
    const out = await resolveMediaOrigin(
      HUB,
      deps({ fetchRole: async () => ({ follow: 'internal', baseUrls: ['http://192.0.2.10:4480'] }), race, pageProtocol: 'https:' }),
    )
    expect(out.url).toBe(HUB)
    expect(race).not.toHaveBeenCalled()
  })
})

describe('fetchRoleEndpoints', () => {
  it('throws when the hub has no such method', async () => {
    await expect(fetchRoleEndpoints({ localNetwork: {} }, 'x')).rejects.toThrow()
    await expect(fetchRoleEndpoints(null, 'x')).rejects.toThrow()
  })
  it('keeps base urls, drops loopback', async () => {
    const query = async (): Promise<unknown> => ({
      roleId: 'x',
      follow: 'internal',
      endpoints: [{ baseUrl: MEDIA, kind: 'public' }, { baseUrl: 'http://127.0.0.1:1', kind: 'loopback' }],
    })
    expect(await fetchRoleEndpoints({ localNetwork: { getRoleEndpoints: { query } } }, 'x')).toEqual({ follow: 'internal', baseUrls: [MEDIA] })
  })
})

describe('cross-origin video gate judges the media origin', () => {
  it('web page on the hub, media on another origin: unsupported', () => {
    const urls = buildMediaUrls({ serverUrl: MEDIA, bearer: null }, absoluteMediaPath)
    expect(urls.resolve('/m/1.mp4')).toBe(`${MEDIA}/m/1.mp4`)
    expect(videoPlaybackSupported({ platform: 'web', serverUrl: urls.serverUrl, pageOrigin: HUB })).toBe(false)
  })
  it('web page on the media origin while connected elsewhere: supported', () => {
    const urls = buildMediaUrls({ serverUrl: MEDIA, bearer: null }, absoluteMediaPath)
    expect(videoPlaybackSupported({ platform: 'web', serverUrl: urls.serverUrl, pageOrigin: MEDIA })).toBe(true)
  })
})

describe('web same-origin rule', () => {
  const role = async () => ({ follow: 'publicEndpoint', baseUrls: [MEDIA] })
  it('a foreign winner is refused on a hub-served page', async () => {
    const out = await resolveMediaOrigin(HUB, deps({ fetchRole: role, race: async () => won(MEDIA), webPageOrigin: HUB }))
    expect(out).toEqual({ url: HUB, reason: 'web-cross-origin' })
  })
  it('a same-origin winner is accepted', async () => {
    const out = await resolveMediaOrigin(HUB, deps({ fetchRole: async () => ({ follow: 'x', baseUrls: [HUB] }), race: async () => won(HUB), webPageOrigin: HUB }))
    expect(out.url).toBe(HUB)
  })
})

describe('role call deadline', () => {
  it('a hub that never answers resolves to the connected server', async () => {
    vi.useFakeTimers()
    try {
      const pending = resolveMediaOrigin(HUB, deps({ fetchRole: () => new Promise(() => undefined) }))
      await vi.advanceTimersByTimeAsync(MEDIA_ROLE_DEADLINE_MS)
      expect(await pending).toEqual({ url: HUB, reason: 'role-timeout' })
    } finally {
      vi.useRealTimers()
    }
  })
})
