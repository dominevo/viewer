import { describe, expect, it, vi } from 'vitest'
import { answeredCallServer, callSoundOf, decideRingServer, isAnsweredCall } from '../answered-ring.js'
import { openAnsweredRing, serverForReply, type RingFlowPorts } from '../ring-flow.js'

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
    soundOf: vi.fn(async () => 'webrtc' as const),
    navigate: vi.fn((path: string) => {
      order.push(`navigate ${path}`)
    }),
    warn: vi.fn(),
    abandon: vi.fn(),
    ...overrides,
  }
  return { value, order }
}

describe('which server an answered ring opens on', () => {
  const base = { activeServerId: 'srv-a', savedServerIds: ['srv-a', 'srv-b'] }

  it('stays on the active server when the ring is its own', () => {
    expect(decideRingServer({ ...base, ringHubId: 'hub-a', serverIdForHub: 'srv-a' })).toEqual({ kind: 'active' })
  })

  it('refuses a ring that names no hub when several servers are saved, never opening a guessed camera', () => {
    expect(decideRingServer({ ...base, ringHubId: undefined, serverIdForHub: null })).toEqual({ kind: 'refuse' })
  })

  it('accepts a ring that names no hub when one server is saved', () => {
    expect(decideRingServer({ activeServerId: 'srv-a', savedServerIds: ['srv-a'], ringHubId: undefined, serverIdForHub: null })).toEqual({
      kind: 'active',
    })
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

  it('does not open the call screen while the switch is still pending', async () => {
    let finish: (r: 'switched') => void = () => undefined
    const pending = new Promise<'switched'>((resolve) => {
      finish = resolve
    })
    const t = ports({ switchServer: vi.fn(() => pending) })
    const flow = openAnsweredRing({ callId: 'evt-pending', deviceId: 7, hubId: 'hub-b' }, t.value)
    await Promise.resolve()
    await Promise.resolve()
    expect(t.value.switchServer).toHaveBeenCalled()
    expect(t.value.navigate).not.toHaveBeenCalled()
    finish('switched')
    expect(await flow).toBe('opened')
    expect(t.value.navigate).toHaveBeenCalledTimes(1)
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
    expect(t.value.abandon).toHaveBeenCalledWith({ callId: 'evt-3', deviceId: 7, hubId: 'hub-b' }, 'switch-failed')
  })

  it('opens nothing for a ring that names a hub it cannot place', async () => {
    const t = ports()
    expect(await openAnsweredRing({ callId: 'evt-4', deviceId: 7, hubId: 'hub-x' }, t.value)).toBe('refused')
    expect(t.value.navigate).not.toHaveBeenCalled()
    expect(isAnsweredCall('evt-4')).toBe(false)
    expect(t.value.warn).toHaveBeenCalled()
    expect(t.value.abandon).toHaveBeenCalledWith({ callId: 'evt-4', deviceId: 7, hubId: 'hub-x' }, 'refused')
  })

  it('ends the call and opens nothing for a ring without a hub when several servers are saved', async () => {
    const t = ports()
    expect(await openAnsweredRing({ callId: 'evt-5', deviceId: 7 }, t.value)).toBe('refused')
    expect(t.value.navigate).not.toHaveBeenCalled()
    expect(t.value.abandon).toHaveBeenCalledWith({ callId: 'evt-5', deviceId: 7 }, 'refused')
  })

  it('does not abandon a ring that opened', async () => {
    const t = ports()
    await openAnsweredRing({ callId: 'evt-6', deviceId: 7, hubId: 'hub-a' }, t.value)
    expect(t.value.abandon).not.toHaveBeenCalled()
  })
})

describe('replying to a ring', () => {
  it('places a decline with the same rule as an answer', async () => {
    const t = ports()
    expect(await serverForReply(undefined, t.value)).toEqual({ placed: false })
    expect(await serverForReply('hub-x', t.value)).toEqual({ placed: false })
    expect(await serverForReply('hub-b', t.value)).toEqual({ placed: true, serverId: 'srv-b' })
    expect(await serverForReply('hub-a', t.value)).toEqual({ placed: true, serverId: null })
    const one = ports({ savedServerIds: () => ['srv-a'] })
    expect(await serverForReply(undefined, one.value)).toEqual({ placed: true, serverId: null })
  })
})

describe('who carries the sound of an answered ring', () => {
  it('is asked once at the answer, after the server is the right one, and kept for the call', async () => {
    const soundOf = vi.fn(async () => 'native' as const)
    const { value, order } = ports({ soundOf })
    await openAnsweredRing({ callId: 'sound-1', deviceId: 7, hubId: 'hub-b' }, value)
    expect(soundOf.mock.calls).toEqual([['sound-1']])
    expect(order).toEqual(['switch', 'navigate /call/7?callId=sound-1'])
    expect(callSoundOf('sound-1')).toBe('native')
    expect(callSoundOf('never-answered')).toBe('webrtc')
  })
})
