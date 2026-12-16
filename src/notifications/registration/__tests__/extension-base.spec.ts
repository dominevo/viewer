import { describe, expect, it } from 'vitest'
import { pickExtensionBase, resolveExtensionBase } from '../extension-base.js'

const ADDRESSES = { lanHttps: 'https://192.0.2.9:4443', lanHttp: 'http://192.0.2.9:4480', publicUrls: ['https://hub.example.com'] }

describe('pickExtensionBase', () => {
  it('a LAN http connection uses the known public https origin', () => {
    expect(pickExtensionBase({ current: 'http://192.0.2.9:4480', addresses: ADDRESSES })).toBe('https://hub.example.com')
  })
  it('an https connection is kept', () => {
    expect(pickExtensionBase({ current: 'https://hub.example.com', addresses: ADDRESSES })).toBe('https://hub.example.com')
    expect(pickExtensionBase({ current: 'https://other.example.com', addresses: null })).toBe('https://other.example.com')
  })
  it('the self-signed LAN https twin is not a base', () => {
    expect(pickExtensionBase({ current: 'https://192.0.2.9:4443', addresses: ADDRESSES })).toBe('https://hub.example.com')
  })
  it('only http known: no base', () => {
    expect(pickExtensionBase({ current: 'http://192.0.2.9:4480', addresses: { ...ADDRESSES, publicUrls: ['http://x.example.com'] } })).toBeNull()
    expect(pickExtensionBase({ current: 'http://192.0.2.9:4480', addresses: null })).toBeNull()
  })
})

describe('resolveExtensionBase', () => {
  it('asks the hub at the live base and picks the public https origin', async () => {
    const asked: string[] = []
    const base = await resolveExtensionBase({
      current: () => 'http://192.0.2.9:4480',
      fetchAddresses: async (u) => (asked.push(u), { addresses: ADDRESSES }),
    })
    expect(base).toBe('https://hub.example.com')
    expect(asked).toEqual(['http://192.0.2.9:4480'])
  })
  it('no connection: no base', async () => {
    expect(await resolveExtensionBase({ current: () => null, fetchAddresses: async () => null })).toBeNull()
  })
})
