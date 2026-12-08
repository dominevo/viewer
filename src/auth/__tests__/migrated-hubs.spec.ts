import { describe, expect, it, vi } from 'vitest'
import {
  importMigratedHubs,
  MAX_MIGRATED_HUB_URLS,
  mergeMigratedHubUrls,
  migratedHubSuggestions,
  narrowMigratedHubUrls,
  prefillUrl,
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
