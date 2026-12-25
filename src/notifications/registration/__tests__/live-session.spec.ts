import { describe, expect, it, vi } from 'vitest'
import { handOverLiveSession, type LiveSessionDeps } from '../live-session.js'

function deps(over: Partial<LiveSessionDeps> = {}) {
  const write = vi.fn(async () => undefined)
  const relayBaseUrl = vi.fn(async (): Promise<string | null> => 'https://relay.example')
  const all: LiveSessionDeps = {
    supported: async () => true,
    registration: async () => ({ relayDeviceId: 'relay-1', appAttestKeyId: 'attest-1' }),
    relayBaseUrl,
    slotOf: async (hubKey) => hubKey,
    write,
    ...over,
  }
  return { all, write, relayBaseUrl }
}

describe('handOverLiveSession', () => {
  it('hands native code the relay and this registration, in the slot the registration lives in', async () => {
    const t = deps({ slotOf: async () => null })
    expect(await handOverLiveSession('hub-a', t.all)).toBe(true)
    expect(t.write).toHaveBeenCalledWith(null, {
      baseUrl: 'https://relay.example',
      relayDeviceId: 'relay-1',
      appAttestKeyId: 'attest-1',
    })
  })

  it('asks nothing of the hub on a binary that cannot show a Live Activity', async () => {
    const t = deps({ supported: async () => false })
    expect(await handOverLiveSession('hub-a', t.all)).toBe(false)
    expect(t.relayBaseUrl).not.toHaveBeenCalled()
    expect(t.write).not.toHaveBeenCalled()
  })

  it.each([
    ['no registration', { registration: async () => null }],
    ['a registration without a relay device', { registration: async () => ({ appAttestKeyId: 'attest-1' }) }],
    ['a hub that names no relay', { relayBaseUrl: async () => null }],
  ] satisfies [string, Partial<LiveSessionDeps>][])('writes nothing for %s', async (_name, over) => {
    const t = deps(over)
    expect(await handOverLiveSession('hub-a', t.all)).toBe(false)
    expect(t.write).not.toHaveBeenCalled()
  })
})
