import { CommandOutcomeUnknownError, DEFAULT_COMMAND_SEND_LIMIT_MS, HubNotConnectedError } from '@dominevo/sdk'
import { DOORBELL_CALL_RING_MS } from '@dominevo/types'
import { describe, expect, it, vi } from 'vitest'
import { replyToRing, RING_LIFE_MS, type RingReplyPorts } from '../ring-reply.js'

function setup(overrides: Partial<RingReplyPorts> = {}) {
  const calls: Array<[string, unknown]> = []
  let clock = 1_000
  const pass = (ms: number): void => {
    clock += ms
  }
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
    now: () => clock,
    sleep: async (ms) => pass(ms),
    warn: vi.fn(),
    ...overrides,
  }
  return { calls, ports, pass, elapsed: () => clock - 1_000 }
}

/** A client whose reply takes `takesMs` and then does what `outcomes` says, the last one from there on. */
function answering(outcomes: readonly (Error | 'known')[], takesMs = 0) {
  const startedAt: number[] = []
  const t = setup({
    client: () => ({
      personalDeviceSelf: {
        answerCall: {
          mutate: async () => {
            const outcome = outcomes[Math.min(startedAt.length, outcomes.length - 1)]
            startedAt.push(t.elapsed())
            t.pass(takesMs)
            if (outcome instanceof Error) throw outcome
            return { known: true }
          },
        },
      },
    }),
  })
  return { ...t, startedAt }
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
    const t = setup({ client: () => null })
    expect(await replyToRing('answer', { callId: 'evt-1', serverId: 'srv-b' }, t.ports)).toBe(false)
    expect(t.calls).toEqual([])
    expect(t.ports.warn).toHaveBeenCalledTimes(1)
    expect(t.elapsed()).toBeLessThanOrEqual(RING_LIFE_MS)
  })

  it('sends the reply again when the socket was still reconnecting: it never reached the hub', async () => {
    const t = answering([new HubNotConnectedError(), new HubNotConnectedError(), 'known'], DEFAULT_COMMAND_SEND_LIMIT_MS)
    expect(await replyToRing('answer', { callId: 'evt-1', serverId: null }, t.ports)).toBe(true)
    expect(t.startedAt).toHaveLength(3)
    expect(t.ports.warn).not.toHaveBeenCalled()
  })

  it.each([
    ['waits its whole send limit', DEFAULT_COMMAND_SEND_LIMIT_MS],
    ['is refused at once', 0],
  ])('never lets a reply outlive the ring when each one %s', async (_label, takesMs) => {
    const t = answering([new HubNotConnectedError()], takesMs)
    expect(await replyToRing('answer', { callId: 'evt-1', serverId: null }, t.ports)).toBe(false)
    expect(t.startedAt.length).toBeGreaterThan(1)
    // Even the last one is given up by the sdk before the hub ends the ring.
    expect((t.startedAt.at(-1) ?? 0) + DEFAULT_COMMAND_SEND_LIMIT_MS).toBeLessThanOrEqual(RING_LIFE_MS)
    expect(t.ports.warn).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['may have reached the hub', new CommandOutcomeUnknownError()],
    ['was refused by the hub', new Error('nope')],
  ])('never repeats a reply that %s', async (_label, error) => {
    const t = answering([error, 'known'])
    expect(await replyToRing('answer', { callId: 'evt-1', serverId: null }, t.ports)).toBe(false)
    expect(t.startedAt).toHaveLength(1)
  })

  it('counts the ring as long as the hub does', () => {
    expect(RING_LIFE_MS).toBe(DOORBELL_CALL_RING_MS)
  })

  it('sends nothing when this phone has no registration at that hub, and never throws on a refusal', async () => {
    const none = setup({ deviceIdFor: async () => null })
    expect(await replyToRing('answer', { callId: 'evt-1', serverId: null }, none.ports)).toBe(false)
    expect(none.calls).toEqual([])
    const refused = setup({ client: () => ({ personalDeviceSelf: { answerCall: { mutate: async () => Promise.reject(new Error('nope')) } } }) })
    expect(await replyToRing('answer', { callId: 'evt-1', serverId: null }, refused.ports)).toBe(false)
  })
})
