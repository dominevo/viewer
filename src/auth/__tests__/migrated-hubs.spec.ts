import { describe, expect, it, vi } from 'vitest'
import {
  importMigratedHubs,
  MAX_MIGRATED_HUB_URLS,
  mergeMigratedHubUrls,
  migratedHubSuggestions,
  narrowMigratedHubUrls,
  prefillUrl,
  verifyMigratedHubUrls,
} from '../migrated-hubs.js'

const log = () => ({ warn: vi.fn() })

describe('narrowMigratedHubUrls', () => {
  it('keeps valid http(s) addresses, drops the rest, dedupes and trims', () => {
    expect(
      narrowMigratedHubUrls(['https://a.example/', ' https://a.example ', 'ftp://x', 'nope', 42, null, 'http://192.0.2.1:4443']),
    ).toEqual(['https://a.example', 'http://192.0.2.1:4443'])
  })
  it('is empty for a payload that is not an array', () => {
    expect(narrowMigratedHubUrls('https://a.example')).toEqual([])
    expect(narrowMigratedHubUrls(undefined)).toEqual([])
  })
  it('is bounded', () => {
    const many = Array.from({ length: 30 }, (_, i) => `https://h${i}.example`)
    expect(narrowMigratedHubUrls(many)).toHaveLength(MAX_MIGRATED_HUB_URLS)
  })
})

describe('mergeMigratedHubUrls / suggestions / prefill', () => {
  it('keeps the stored ones first and adds new ones once', () => {
    expect(mergeMigratedHubUrls(['https://a.example'], ['https://b.example', 'https://a.example/'])).toEqual([
      'https://a.example',
      'https://b.example',
    ])
  })
  it('skips an address a discovered hub already offers', () => {
    const hub = { key: 'k', hubId: null, nodeId: null, version: null, url: 'https://a.example', httpUrl: null, publicUrls: [], name: 'a' }
    expect(migratedHubSuggestions(['https://a.example', 'https://b.example'], [hub]).map((h) => h.url)).toEqual(['https://b.example'])
  })
  it('prefills only an empty field with no remembered address', () => {
    expect(prefillUrl('https://', null, ['https://a.example'])).toBe('https://a.example')
    expect(prefillUrl('https://typed.example', null, ['https://a.example'])).toBeNull()
    expect(prefillUrl('https://', 'https://last.example', ['https://a.example'])).toBeNull()
  })
})

describe('importMigratedHubs', () => {
  it('persists, then acks, in that order', async () => {
    const order: string[] = []
    const bridge = {
      migratedHubUrls: async () => ['https://a.example', 'bad'],
      ackMigratedHubUrls: async () => void order.push('ack'),
    }
    const persist = vi.fn(async () => void order.push('persist'))
    const got = await importMigratedHubs(bridge, { persist, log: log() })
    expect(got).toEqual(['https://a.example'])
    expect(persist).toHaveBeenCalledWith(['https://a.example'])
    expect(order).toEqual(['persist', 'ack'])
  })
  it('never acks when persisting throws', async () => {
    const ack = vi.fn(async () => undefined)
    const l = log()
    const got = await importMigratedHubs(
      { migratedHubUrls: async () => ['https://a.example'], ackMigratedHubUrls: ack },
      { persist: async () => { throw new Error('disk') }, log: l },
    )
    expect(got).toEqual([])
    expect(ack).not.toHaveBeenCalled()
    expect(l.warn).toHaveBeenCalledWith('login', expect.any(String), { message: 'disk' })
  })
  it('logs a failed read and changes nothing', async () => {
    const persist = vi.fn(async () => undefined)
    const l = log()
    const got = await importMigratedHubs(
      { migratedHubUrls: async () => { throw new Error('ipc') }, ackMigratedHubUrls: async () => undefined },
      { persist, log: l },
    )
    expect(got).toEqual([])
    expect(persist).not.toHaveBeenCalled()
    expect(l.warn).toHaveBeenCalledTimes(1)
  })
  it('keeps the addresses when only the ack fails', async () => {
    const l = log()
    const got = await importMigratedHubs(
      { migratedHubUrls: async () => ['https://a.example'], ackMigratedHubUrls: async () => { throw new Error('ipc') } },
      { persist: async () => undefined, log: l },
    )
    expect(got).toEqual(['https://a.example'])
    expect(l.warn).toHaveBeenCalledTimes(1)
  })
  it('is a no-op for an older shell without the methods, and with no bridge', async () => {
    const persist = vi.fn(async () => undefined)
    expect(await importMigratedHubs({ migratedHubUrls: async () => ['https://a.example'] }, { persist, log: log() })).toEqual([])
    expect(await importMigratedHubs(null, { persist, log: log() })).toEqual([])
    expect(persist).not.toHaveBeenCalled()
  })
  it('does not ack an empty list', async () => {
    const ack = vi.fn(async () => undefined)
    await importMigratedHubs({ migratedHubUrls: async () => [], ackMigratedHubUrls: ack }, { persist: async () => undefined, log: log() })
    expect(ack).not.toHaveBeenCalled()
  })
})

describe('migratedHubSuggestions by hostname', () => {
  const hub = (over: Partial<{ url: string; httpUrl: string | null; publicUrls: string[] }>) => ({
    key: 'k', hubId: null, nodeId: null, version: null, url: 'https://found.example:4443', httpUrl: null, publicUrls: [], name: 'a', ...over,
  })
  it('drops a migrated address whose hostname a discovered address has, whatever port and scheme', () => {
    const found = hub({ url: 'https://h.example:4443', httpUrl: 'http://192.0.2.7:4480', publicUrls: ['https://pub.example'] })
    const rows = migratedHubSuggestions(['https://h.example', 'http://192.0.2.7', 'https://pub.example:8443', 'https://other.example'], [found])
    expect(rows.map((r) => r.url)).toEqual(['https://other.example'])
  })
  it('gives way to a discovered hub on the same host even when the migrated port differs (discovery lists its own ports)', () => {
    const found = hub({ url: 'https://h.example:4443' })
    expect(migratedHubSuggestions(['https://h.example:8443', 'http://H.example'], [found])).toEqual([])
  })
  it('collapses migrated addresses that share a hostname, keeping the first', () => {
    const rows = migratedHubSuggestions(['https://a.example:4443', 'http://a.example', 'https://b.example'], [])
    expect(rows.map((r) => r.url)).toEqual(['https://a.example:4443', 'https://b.example'])
  })
})

describe('verifyMigratedHubUrls', () => {
  const answer = (alive: readonly string[]) => ({
    now: () => 0,
    fetchImpl: async (url: string) => {
      if (!alive.some((a) => url.startsWith(a))) throw new Error('refused')
      return { status: 200 }
    },
  })
  it('keeps only the addresses whose /health answered, in order, and logs each dropped one once', async () => {
    const warn = vi.fn()
    const reported = new Set<string>()
    const deps = { ...answer(['https://a.example']), log: { warn }, reported }
    const urls = ['https://a.example', 'https://dead.example']
    expect(await verifyMigratedHubUrls(urls, deps)).toEqual(['https://a.example'])
    expect(await verifyMigratedHubUrls(urls, deps)).toEqual(['https://a.example'])
    expect(warn).toHaveBeenCalledTimes(1)
  })
  it('treats a non-2xx answer as dead', async () => {
    const deps = { now: () => 0, fetchImpl: async () => ({ status: 404 }), log: { warn: vi.fn() } }
    expect(await verifyMigratedHubUrls(['https://a.example'], deps)).toEqual([])
  })
})
