import { describe, expect, it } from 'vitest'
import * as served from '@dominevo/types'
import {
  HUB_ID_PATTERN,
  HUB_MDNS_QUERY_NAME,
  HUB_MDNS_ROLE,
  HUB_MDNS_SERVICE_TYPE,
  HUB_MDNS_TXT_KEYS,
  INITIAL_HUB_SEARCH,
  hubCandidateUrls,
  hubSuggestionDetail,
  parseHubService,
  withService,
  type MdnsService,
} from '../hub-discovery-model.js'

const HUB_ID = 'hub-0123456789abcdef'

function service(over: Partial<MdnsService> & { txt?: Record<string, string> } = {}): MdnsService {
  return {
    name: 'Home hub',
    host: 'hub.local.',
    port: 443,
    addresses: ['192.0.2.9', 'fe80::1'],
    ...over,
    txt: { role: 'hub', hubId: HUB_ID, nodeId: 'hub', version: '0.9.1', url: 'https://hub.lan:8443', ...over.txt },
  }
}

describe('the viewer copy of the advertisement constants', () => {
  // The viewer cannot value-import the bare `@dominevo/types` (it is not in
  // `/client`), so the constants are copied; this spec fails when they drift.
  it('matches the published @dominevo/types', () => {
    expect(HUB_MDNS_SERVICE_TYPE).toBe(served.HUB_MDNS_SERVICE_TYPE)
    // The published package may predate the address keys: everything it has must agree.
    expect(HUB_MDNS_TXT_KEYS).toMatchObject(served.HUB_MDNS_TXT_KEYS)
    // Server commit 0c6861e8d4 (packages/types hub-address.ts).
    expect(HUB_MDNS_TXT_KEYS.httpUrl).toBe('httpUrl')
    expect(HUB_MDNS_TXT_KEYS.publicUrl).toBe('publicUrl')
    expect(HUB_MDNS_TXT_KEYS.publicUrls).toBe('publicUrls')
    expect(HUB_MDNS_QUERY_NAME).toBe(served.HUB_MDNS_QUERY_NAME)
    expect(HUB_MDNS_ROLE).toBe(served.HUB_MDNS_ROLE)
    expect(HUB_ID_PATTERN.source).toBe(served.HUB_ID_PATTERN.source)
  })
})

describe('parseHubService', () => {
  it('prefers the TXT url over the resolved address', () => {
    expect(parseHubService(service())?.url).toBe('https://hub.lan:8443')
  })

  it('falls back to the IPv4 address and port when the TXT url is missing or not a bare https origin', () => {
    expect(parseHubService(service({ port: 8443, txt: { url: '' } }))?.url).toBe('https://192.0.2.9:8443')
    expect(parseHubService(service({ txt: { url: 'http://hub.lan' } }))?.url).toBe('https://192.0.2.9')
  })

  it('skips a present role that is not hub; a service with no role is accepted (as the CLI)', () => {
    expect(parseHubService(service({ txt: { role: 'agent' } }))).toBeNull()
    expect(parseHubService(service({ txt: { role: '' } }))).not.toBeNull()
  })

  it('refuses a service that is neither role=hub nor carries a hubId, and the phone itself', () => {
    expect(parseHubService(service({ txt: { role: '', hubId: '' } }))).toBeNull()
    expect(parseHubService(service({ name: 'rnzeroconf-4F2A', txt: {} }))).toBeNull()
    expect(parseHubService(service({ name: 'RNZeroconf-4F2A' }))).toBeNull()
    expect(parseHubService(service({ txt: { role: 'hub', hubId: '' } }))).not.toBeNull()
  })

  it('reads identity, version and name; an invalid hubId is dropped, not trusted', () => {
    expect(parseHubService(service())).toMatchObject({ key: HUB_ID, hubId: HUB_ID, nodeId: 'hub', version: '0.9.1', name: 'Home hub' })
    expect(parseHubService(service({ txt: { hubId: 'nope' } }))?.hubId).toBeNull()
  })
})

describe('withService', () => {
  it('de-duplicates by hubId and keeps the first place', () => {
    let state = withService(INITIAL_HUB_SEARCH, service())
    state = withService(state, service({ name: 'Other', txt: { hubId: 'hub-aaaaaaaaaaaaaaaa', url: 'https://b.lan' } }))
    state = withService(state, service({ addresses: ['10.0.0.5'], txt: { url: 'https://hub.lan:8443', version: '' } }))
    expect(state.hubs.map((h) => h.hubId)).toEqual([HUB_ID, 'hub-aaaaaaaaaaaaaaaa'])
    expect(state.status).toBe('searching')
  })

  it('ignores a service that is not a hub', () => {
    expect(withService(INITIAL_HUB_SEARCH, service({ txt: { role: 'agent' } })).hubs).toEqual([])
  })
})

describe('hubSuggestionDetail', () => {
  it('shows the address and the version', () => {
    const hub = parseHubService(service())
    expect(hub && hubSuggestionDetail(hub)).toBe('hub.lan:8443 · v0.9.1')
  })
})

describe('announced addresses (#811)', () => {
  const full = (): MdnsService =>
    service({
      txt: {
        httpUrl: 'http://192.0.2.9:4480',
        publicUrl: 'https://hub.example.com',
        publicUrls: 'https://a.example.org,https://b.example.net:8443',
      },
    })

  it('carries every address, in the order they are tried', () => {
    const hub = parseHubService(full())
    expect(hub?.httpUrl).toBe('http://192.0.2.9:4480')
    expect(hub?.publicUrls).toEqual(['https://hub.example.com', 'https://a.example.org', 'https://b.example.net:8443'])
    expect(hub === null ? [] : hubCandidateUrls(hub)).toEqual([
      'https://hub.lan:8443',
      'http://192.0.2.9:4480',
      'https://hub.example.com',
      'https://a.example.org',
      'https://b.example.net:8443',
    ])
  })

  it('omits what the hub did not announce and refuses a malformed entry', () => {
    const bare = parseHubService(service())
    expect(bare?.httpUrl).toBeNull()
    expect(bare?.publicUrls).toEqual([])
    const bad = parseHubService(service({ txt: { httpUrl: 'ftp://x', publicUrls: 'nope,https://ok.example.org/path,https://ok.example.org' } }))
    expect(bad?.httpUrl).toBeNull()
    expect(bad?.publicUrls).toEqual(['https://ok.example.org'])
  })
})
