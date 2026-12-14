/**
 * hub-addresses — the chips of the login picker (planning#1231): which address is selected until the
 * operator chooses (the rule `chooseHubUrl` always used), and the hub's `getHubAddresses` answer read
 * at the boundary (valid, absent on an older hub, junk).
 */
import { describe, expect, it } from 'vitest'

import {
  addressChips,
  addressesOfDiscovered,
  allChips,
  defaultChipUrl,
  fetchHubAddresses,
  HUB_ADDRESSES_TIMEOUT_MS,
  parseHubAddresses,
  selectedChipUrl,
  type Reach,
} from '../hub-addresses.js'
import { chooseHubUrl } from '../hub-reach.js'
import type { CandidateProbeDeps } from '../candidate-probe.js'
import type { DiscoveredHub } from '../hub-discovery-model.js'

const HTTPS = 'https://192.0.2.9:4443'
const HTTP = 'http://192.0.2.9:4480'
const PUBLIC = 'https://hub.example.com'
const OTHER = 'https://hub2.example.com'
const OTHER2 = 'https://hub3.example.com'

const hub: DiscoveredHub = {
  key: 'hub-0123456789abcdef',
  hubId: 'hub-0123456789abcdef',
  nodeId: null,
  version: '1.42.0',
  url: HTTPS,
  httpUrl: HTTP,
  publicUrls: [PUBLIC, OTHER, OTHER2],
  name: 'Home hub',
}
const chips = addressChips(addressesOfDiscovered(hub), null)

describe('chips of a discovered hub', () => {
  it('names LAN https, LAN http and the first public origin; the rest fold behind +N', () => {
    expect(chips.main.map((c) => [c.kind, c.url])).toEqual([['lanHttps', HTTPS], ['lanHttp', HTTP], ['public', PUBLIC]])
    expect(chips.more.map((c) => c.url)).toEqual([OTHER, OTHER2])
  })

  it('leaves out plain http for an https page', () => {
    expect(allChips(addressChips(addressesOfDiscovered(hub), 'https:')).map((c) => c.url)).not.toContain(HTTP)
  })
})

describe('default selection', () => {
  const reach = (r: Record<string, Reach>): Record<string, Reach> => r

  it('is the first address that answered, in priority order', () => {
    expect(defaultChipUrl(chips, reach({ [HTTPS]: 'tls', [HTTP]: 'ok', [PUBLIC]: 'ok' }), HTTPS)).toBe(HTTP)
    expect(defaultChipUrl(chips, reach({ [HTTPS]: 'ok', [HTTP]: 'ok' }), HTTPS)).toBe(HTTPS)
  })

  it('is the https address while nothing answered or nothing is checked, as chooseHubUrl falls back', () => {
    expect(defaultChipUrl(chips, reach({}), HTTPS)).toBe(HTTPS)
    expect(defaultChipUrl(chips, reach({ [HTTPS]: 'fail', [HTTP]: 'fail' }), HTTPS)).toBe(HTTPS)
  })

  it('agrees with chooseHubUrl for the same answers', async () => {
    const up = [HTTP, PUBLIC]
    const deps: CandidateProbeDeps = {
      now: () => 0,
      fetchImpl: async (url) => {
        if (up.some((u) => url.startsWith(u))) return { status: 200 }
        throw new Error('Network request failed')
      },
    }
    const picked = await chooseHubUrl(hub, null, deps)
    const answered: Record<string, Reach> = Object.fromEntries(allChips(chips).map((c) => [c.url, up.includes(c.url) ? 'ok' : 'fail']))
    expect(defaultChipUrl(chips, answered, hub.url)).toBe(picked)
  })
})

describe('the chip the operator chose', () => {
  it('wins over the default while it is offered', () => {
    expect(selectedChipUrl(chips, { [HTTPS]: 'ok' }, PUBLIC, HTTPS)).toBe(PUBLIC)
    expect(selectedChipUrl(chips, { [HTTPS]: 'ok' }, OTHER2, HTTPS)).toBe(OTHER2)
  })

  it('is dropped when the address is no longer offered', () => {
    expect(selectedChipUrl(chips, { [HTTPS]: 'ok' }, 'https://gone.example.com', HTTPS)).toBe(HTTPS)
  })
})

describe('parseHubAddresses', () => {
  const valid = { hubId: 'hub-0123456789abcdef', version: '1.42.0', lanHttps: HTTPS, lanHttp: HTTP, public: PUBLIC, publicOthers: [OTHER] }

  it('reads the documented shape', () => {
    expect(parseHubAddresses(valid)).toEqual({
      hubId: 'hub-0123456789abcdef',
      version: '1.42.0',
      addresses: { lanHttps: HTTPS, lanHttp: HTTP, publicUrls: [PUBLIC, OTHER] },
    })
  })

  it('takes an answer with nulls and keeps what is there', () => {
    expect(parseHubAddresses({ ...valid, hubId: null, version: null, lanHttps: null, lanHttp: null, publicOthers: [] })).toEqual({
      hubId: null,
      version: null,
      addresses: { lanHttps: null, lanHttp: null, publicUrls: [PUBLIC] },
    })
  })

  it('drops a value that is not an origin and reads junk as no answer', () => {
    expect(parseHubAddresses({ ...valid, lanHttp: 'javascript:alert(1)', public: 'https://u:p@x.example/path', publicOthers: [7, null, OTHER] })?.addresses).toEqual({
      lanHttps: HTTPS,
      lanHttp: null,
      publicUrls: [OTHER],
    })
    for (const junk of [null, undefined, 'text', 4, [], {}, { lanHttps: 5, publicOthers: 'x' }]) expect(parseHubAddresses(junk)).toBeNull()
  })
})

describe('fetchHubAddresses', () => {
  const answer = (body: unknown, ok = true): typeof fetch => async () => new Response(JSON.stringify(body), { status: ok ? 200 : 404 })

  it('reads a tRPC envelope', async () => {
    const out = await fetchHubAddresses('https://hub.example.com/', answer({ result: { data: { json: { hubId: null, version: '1', lanHttps: HTTPS, lanHttp: null, public: null, publicOthers: [] } } } }))
    expect(out?.addresses.lanHttps).toBe(HTTPS)
  })

  it('an older hub (no procedure), an offline hub and junk are all "no chips"', async () => {
    expect(await fetchHubAddresses('https://hub.example.com', answer({ error: { message: 'No procedure found on path "auth.getHubAddresses"' } }, false))).toBeNull()
    expect(await fetchHubAddresses('https://hub.example.com', async () => { throw new Error('offline') })).toBeNull()
    expect(await fetchHubAddresses('https://hub.example.com', answer({ result: { data: { json: 'x' } } }))).toBeNull()
    expect(await fetchHubAddresses('https://hub.example.com', answer('<html>'))).toBeNull()
  })

  it('bounds the request: a hub that hangs is abandoned, not left pending', async () => {
    let signal: AbortSignal | null | undefined
    await fetchHubAddresses('https://hub.example.com', async (_url, init) => {
      signal = init?.signal
      throw new Error('stop')
    })
    expect(signal).toBeInstanceOf(AbortSignal)
    expect(signal?.aborted).toBe(false)
    // The hung fetch settles to "no chips" the moment the signal fires.
    const hung = fetchHubAddresses('https://hub.example.com', (_url, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))))
    const raced = await Promise.race([hung, new Promise((r) => setTimeout(() => r('pending'), HUB_ADDRESSES_TIMEOUT_MS + 1500))])
    expect(raced).toBeNull()
  }, 10_000)
})
