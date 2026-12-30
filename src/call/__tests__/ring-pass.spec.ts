/**
 * @vitest-environment node
 *
 * The pass of a doorbell call is kept with the ring, from the first state native publishes of it until its end
 * (planning#1756).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { resetCallEnds } from '../call-over.js'
import { noteAnsweredCall } from '../answered-ring.js'
import type { CallPassAnswer } from '../call-pass.js'
import { attachRingPassConnection, followRingPasses, isCallHubTooOld, resetRingPasses } from '../ring-pass.js'

const { askPass, bound } = vi.hoisted(() => ({
  askPass: vi.fn<(input: { readonly callId: string; readonly serverId: string | null }) => Promise<CallPassAnswer>>(),
  bound: { id: 'srv' as string | null },
}))
vi.mock('../call-pass-adapter.js', () => ({ callPassPort: { ask: askPass }, hubProofAt: () => Promise.resolve('no-key') }))
vi.mock('../../notifications/registration/runtime.js', () => ({ getBoundHubServerId: () => bound.id }))

type Body = Readonly<Record<string, unknown>>

function harness(options: { servers?: number; state?: Body | null } = {}) {
  const listeners = new Map<string, (body: Body) => void>()
  const connection = { address: 'https://hub.example' as string | null, person: 1 }
  const handRingPass = vi.fn<(...args: [string, string, string, number, number]) => Promise<string | null>>(async () => null)
  const ringCallState = vi.fn(async () => options.state ?? null)
  const follow = followRingPasses(
    {
      onRingEvent: (event, listener) => {
        listeners.set(event, listener)
        return () => {
          listeners.delete(event)
        }
      },
      ringCallState,
      handRingPass,
    },
    () => options.servers ?? 1,
  )
  const detach = attachRingPassConnection({ address: () => connection.address, person: () => connection.person })
  const say = (callId: string, over: Body = {}): void =>
    listeners.get('onRingCall')?.({ callId, deviceId: 7, state: 'ringing', needsPass: true, ...over })
  return { follow, detach, say, connection, handRingPass, ringCallState, listeners }
}

const PASS: CallPassAnswer = { status: 'ok', deviceId: 7, talk: true, token: 'tok', expiresAt: 600_000 }
const pause = (ms = 0): Promise<void> => vi.advanceTimersByTimeAsync(ms).then(() => undefined)

beforeEach(() => {
  resetCallEnds()
  vi.useFakeTimers()
  vi.setSystemTime(0)
  resetRingPasses()
  bound.id = 'srv'
  askPass.mockReset()
  askPass.mockResolvedValue(PASS)
})

describe('the pass of a ring', () => {
  it('is asked while it still rings, with no screen', async () => {
    const t = harness()
    t.say('ringing')
    await pause()
    expect(t.handRingPass.mock.calls).toEqual([['ringing', 'https://hub.example', 'tok', 7, 600_000]])
  })

  it('is one for a call, however often its state is said or read, and a second ring has its own', async () => {
    const t = harness({ state: { callId: 'one', deviceId: 7, state: 'connecting', needsPass: true } })
    let answer: (value: CallPassAnswer) => void = () => undefined
    askPass.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    t.say('one')
    await t.follow.read('one')
    t.say('one', { state: 'connecting' })
    await pause()
    expect(askPass).toHaveBeenCalledTimes(1)
    answer(PASS)
    t.say('two')
    await pause()
    expect(askPass.mock.calls.map(([input]) => input.callId)).toEqual(['one', 'two'])
  })

  it('the app opened by the answer reads the state and waits for the connection', async () => {
    const t = harness({ state: { callId: 'cold', deviceId: 7, state: 'connecting', needsPass: true } })
    t.connection.address = null
    noteAnsweredCall('cold', 'srv', 'native')
    await t.follow.read('cold')
    await pause(5_000)
    expect(askPass).not.toHaveBeenCalled()
    t.connection.address = 'https://hub.example'
    await pause(1_000)
    expect(t.handRingPass).toHaveBeenCalledTimes(1)
  })

  it('waits for the server the ring was opened on: nothing is asked of another one', async () => {
    const t = harness({ servers: 2 })
    bound.id = 'other'
    t.say('switching')
    await pause(2_000)
    expect(askPass, 'which hub rang is not known before the answer').not.toHaveBeenCalled()
    noteAnsweredCall('switching', 'srv', 'native')
    await pause(2_000)
    expect(askPass, 'the app is still on the other one').not.toHaveBeenCalled()
    bound.id = 'srv'
    await pause(1_000)
    expect(askPass.mock.calls).toEqual([[{ callId: 'switching', serverId: 'srv' }]])
  })

  it('the server changes between the ask and the answer: nothing is handed over', async () => {
    const t = harness()
    noteAnsweredCall('moved', 'srv', 'native')
    let answer: (value: CallPassAnswer) => void = () => undefined
    askPass.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    t.say('moved')
    await pause()
    bound.id = 'other'
    answer(PASS)
    await pause(3_000)
    expect(t.handRingPass).not.toHaveBeenCalled()
  })

  it.each<[string, Body]>([
    ['its state says ended', { state: 'ended' }],
    ['no longer needs one', { needsPass: false }],
  ])('a call that %s asks nothing more', async (_name, over) => {
    const t = harness()
    t.connection.address = null
    t.say('gone')
    t.say('gone', over)
    t.connection.address = 'https://hub.example'
    await pause(3_000)
    expect(askPass).not.toHaveBeenCalled()
  })

  it('a ring that ends on the system call screen asks nothing more, also if its state is heard again', async () => {
    const t = harness()
    t.connection.address = null
    t.say('declined')
    t.listeners.get('onRingEnded')?.({ callId: 'declined', cause: 'declined' })
    t.say('declined')
    t.connection.address = 'https://hub.example'
    await pause(3_000)
    expect(askPass).not.toHaveBeenCalled()
  })

  it('a hub that cannot give one is remembered for the call', async () => {
    const t = harness()
    askPass.mockResolvedValue({ status: 'not-supported' })
    t.say('old-hub')
    await pause()
    expect(isCallHubTooOld('old-hub')).toBe(true)
    expect(isCallHubTooOld('another')).toBe(false)
  })
})
