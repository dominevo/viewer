import { describe, expect, it, vi } from 'vitest'
import { answeredCallServer, decideRingServer, isAnsweredCall } from '../answered-ring.js'
import { openAnsweredRing, type RingFlowPorts } from '../ring-flow.js'

function ports(overrides: Partial<RingFlowPorts> = {}) {
  const order: string[] = []
  const value: RingFlowPorts = {
    activeServerId: () => 'srv-a',
    savedServerIds: () => ['srv-a', 'srv-b'],
    serverIdForHub: async (hub) => ({ 'hub-a': 'srv-a', 'hub-b': 'srv-b' })[hub] ?? null,
    switchServer: vi.fn(async () => {
      order.push('switch')
      return 'switched' as const
    }),
    navigate: vi.fn((path: string) => {
      order.push(`navigate ${path}`)
    }),
    warn: vi.fn(),
    ...overrides,
  }
  return { value, order }
}

describe('which server an answered ring opens on', () => {
  const base = { activeServerId: 'srv-a', savedServerIds: ['srv-a', 'srv-b'] }

  it('stays on the active server when the ring is its own, or names no hub', () => {
    expect(decideRingServer({ ...base, ringHubId: 'hub-a', serverIdForHub: 'srv-a' })).toEqual({ kind: 'active' })
    expect(decideRingServer({ ...base, ringHubId: undefined, serverIdForHub: null })).toEqual({ kind: 'active' })
  })

  it('switches to the saved server whose registration holds the ring hub', () => {
    expect(decideRingServer({ ...base, ringHubId: 'hub-b', serverIdForHub: 'srv-b' })).toEqual({ kind: 'switch', serverId: 'srv-b' })
  })

  it('refuses a hub nobody here registered when several servers are saved, never guessing a camera', () => {
    expect(decideRingServer({ ...base, ringHubId: 'hub-x', serverIdForHub: null })).toEqual({ kind: 'refuse' })
    expect(decideRingServer({ ...base, ringHubId: 'hub-b', serverIdForHub: 'srv-gone' })).toEqual({ kind: 'refuse' })
  })

  it('with one saved server there is nothing to confuse', () => {
    expect(decideRingServer({ activeServerId: 'srv-a', savedServerIds: ['srv-a'], ringHubId: 'hub-x', serverIdForHub: null })).toEqual({
      kind: 'active',
    })
  })
})

describe('answering a ring', () => {
  it('switches to the named server BEFORE it opens the call screen, and remembers the answer for it', async () => {
    const t = ports()
    const outcome = await openAnsweredRing({ callId: 'evt-1', deviceId: 7, hubId: 'hub-b' }, t.value)
    expect(outcome).toBe('opened')
    expect(t.order).toEqual(['switch', 'navigate /call/7?callId=evt-1'])
    expect(t.value.switchServer).toHaveBeenCalledWith('srv-b')
    expect(isAnsweredCall('evt-1')).toBe(true)
    expect(answeredCallServer('evt-1')).toBe('srv-b')
  })

  it('opens on the active server without a switch when the ring is its own', async () => {
    const t = ports()
    expect(await openAnsweredRing({ callId: 'evt-2', deviceId: 7, hubId: 'hub-a' }, t.value)).toBe('opened')
    expect(t.value.switchServer).not.toHaveBeenCalled()
    expect(answeredCallServer('evt-2')).toBe('srv-a')
  })

  it('opens nothing, and does not let the microphone open, when the named server cannot be made active', async () => {
    const t = ports({ switchServer: vi.fn(async () => 'failed' as const) })
    expect(await openAnsweredRing({ callId: 'evt-3', deviceId: 7, hubId: 'hub-b' }, t.value)).toBe('switch-failed')
    expect(t.value.navigate).not.toHaveBeenCalled()
    expect(isAnsweredCall('evt-3')).toBe(false)
  })

  it('opens nothing for a ring that names a hub it cannot place', async () => {
    const t = ports()
    expect(await openAnsweredRing({ callId: 'evt-4', deviceId: 7, hubId: 'hub-x' }, t.value)).toBe('refused')
    expect(t.value.navigate).not.toHaveBeenCalled()
    expect(isAnsweredCall('evt-4')).toBe(false)
    expect(t.value.warn).toHaveBeenCalled()
  })
})
