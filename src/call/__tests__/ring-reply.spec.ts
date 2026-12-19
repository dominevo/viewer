import { describe, expect, it, vi } from 'vitest'
import { replyToRing, REPLY_ATTEMPTS, type RingReplyPorts } from '../ring-reply.js'

function setup(overrides: Partial<RingReplyPorts> = {}) {
  const calls: Array<[string, unknown]> = []
  const client = {
    personalDeviceSelf: {
      answerCall: { mutate: async (input: unknown) => (calls.push(['answerCall', input]), { known: true }) },
      declineCall: { mutate: async (input: unknown) => (calls.push(['declineCall', input]), { known: true }) },
    },
  }
  const ports: RingReplyPorts = {
    client: () => client,
    deviceIdFor: async () => 42,
    installationId: async () => 'install-1',
    sleep: async () => undefined,
    warn: vi.fn(),
    ...overrides,
  }
  return { calls, ports }
}

describe('replying to a ring', () => {
  it('tells the hub this phone answered, with the phone id at THAT hub and the call id', async () => {
    const t = setup()
    expect(await replyToRing('answer', { callId: 'evt-1', serverId: 'srv-b' }, t.ports)).toBe(true)
    expect(t.calls).toEqual([['answerCall', { deviceId: 42, installationId: 'install-1', callId: 'evt-1' }]])
  })

  it('declines through its own method', async () => {
    const t = setup()
    await replyToRing('decline', { callId: 'evt-1', serverId: null }, t.ports)
    expect(t.calls.map(([name]) => name)).toEqual(['declineCall'])
  })

  it('waits for the hub to be connected, then gives up quietly (the hub ends the ring on its own timer)', async () => {
    const sleep = vi.fn(async () => undefined)
    const t = setup({ client: () => null, sleep })
    expect(await replyToRing('answer', { callId: 'evt-1', serverId: 'srv-b' }, t.ports)).toBe(false)
    expect(sleep).toHaveBeenCalledTimes(REPLY_ATTEMPTS)
    expect(t.calls).toEqual([])
  })

  it('sends nothing when this phone has no registration at that hub, and never throws on a refusal', async () => {
    const none = setup({ deviceIdFor: async () => null })
    expect(await replyToRing('answer', { callId: 'evt-1', serverId: null }, none.ports)).toBe(false)
    expect(none.calls).toEqual([])
    const refused = setup({ client: () => ({ personalDeviceSelf: { answerCall: { mutate: async () => Promise.reject(new Error('nope')) } } }) })
    expect(await replyToRing('answer', { callId: 'evt-1', serverId: null }, refused.ports)).toBe(false)
  })
})
