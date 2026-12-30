/**
 * @vitest-environment node
 *
 * The pass of an answered call is asked for by the signed-in app and handed to native (planning#1756).
 */
import { describe, expect, it, vi } from 'vitest'

import { keepCallPass, PASS_RENEW_BEFORE_MS, PASS_RETRY_MS, type CallPassAnswer, type CallPassKeeping } from '../call-pass.js'
import { callPassPort, hubProvedAt } from '../call-pass-adapter.js'

const CALL = { callId: 'c-1', deviceId: 7, serverId: 'srv' }
const PASS: CallPassAnswer = { status: 'ok', deviceId: 7, talk: true, token: 'pass-token', expiresAt: 600_000 }

function setup(options: { answers?: CallPassAnswer[]; addresses?: (string | null)[]; proofs?: boolean[] } = {}) {
  const answers = [...(options.answers ?? [PASS])]
  const addresses = [...(options.addresses ?? ['https://hub.example'])]
  const proofs = [...(options.proofs ?? [true])]
  const next = <T>(list: T[]): T => (list.length > 1 ? (list.shift() as T) : (list[0] as T))
  const slept: number[] = []
  let wake: (() => void) | null = null
  const ask = vi.fn(async () => next(answers))
  const hand = vi.fn<CallPassKeeping['hand']>(async () => null)
  const proved = vi.fn(async () => next(proofs))
  const ports: CallPassKeeping = {
    port: { ask },
    address: () => next(addresses),
    proved,
    hand,
    now: () => 0,
    sleep: (ms) =>
      new Promise((resolve) => {
        slept.push(ms)
        wake = resolve
      }),
    warn: vi.fn(),
  }
  const turn = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  return { ports, ask, hand, proved, slept, turn, wake: async () => { wake?.(); await turn() } }
}

describe('the pass of a call', () => {
  it('is handed with the address the app is on, and asked and handed again before it expires', async () => {
    const t = setup()
    const stop = keepCallPass(CALL, t.ports)
    await t.turn()
    expect(t.ask).toHaveBeenCalledWith({ callId: 'c-1', serverId: 'srv' })
    expect(t.hand.mock.calls).toEqual([['c-1', 'https://hub.example', 'pass-token', 7]])
    expect(t.slept).toEqual([600_000 - PASS_RENEW_BEFORE_MS])
    await t.wake()
    expect(t.hand).toHaveBeenCalledTimes(2)
    stop()
  })

  it('waits while the server switch is still connecting', async () => {
    const t = setup({ addresses: [null, 'https://hub.example'] })
    const stop = keepCallPass(CALL, t.ports)
    await t.turn()
    expect(t.ask).not.toHaveBeenCalled()
    expect(t.slept).toEqual([PASS_RETRY_MS])
    await t.wake()
    expect(t.hand).toHaveBeenCalledTimes(1)
    stop()
  })

  it('hands nothing after the call: the person signed out, the pass came late', async () => {
    let answer: (a: CallPassAnswer) => void = () => undefined
    const t = setup()
    t.ask.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    const stop = keepCallPass(CALL, t.ports)
    await t.turn()
    stop()
    answer(PASS)
    await t.turn()
    expect(t.hand).not.toHaveBeenCalled()
    expect(t.slept).toEqual([])
  })

  it('at an http address is not even asked for without the hub proof', async () => {
    const t = setup({ addresses: ['http://hub.local'], proofs: [false] })
    keepCallPass(CALL, t.ports)
    await t.turn()
    expect(t.proved).toHaveBeenCalledWith('http://hub.local', 'srv')
    expect(t.ask).not.toHaveBeenCalled()
    expect(t.hand).not.toHaveBeenCalled()
  })

  it('at an http address is not handed over when the proof fails after the asking', async () => {
    const t = setup({ addresses: ['http://hub.local'], proofs: [true, false] })
    keepCallPass(CALL, t.ports)
    await t.turn()
    expect(t.ask).toHaveBeenCalledTimes(1)
    expect(t.hand).not.toHaveBeenCalled()
  })

  it.each<[CallPassAnswer, boolean]>([
    [{ status: 'refused', reason: 'unavailable' }, true],
    [{ status: 'unreachable' }, true],
    [{ status: 'refused', reason: 'unknown' }, false],
    [{ status: 'refused', reason: 'no-access' }, false],
    [{ status: 'refused', reason: 'camera-gone' }, false],
    [{ status: 'refused', reason: 'camera-disabled' }, false],
    [{ status: 'not-supported' }, false],
  ])('%j is asked again: %s', async (answer, again) => {
    const t = setup({ answers: [answer] })
    const stop = keepCallPass(CALL, t.ports)
    await t.turn()
    expect(t.slept).toEqual(again ? [PASS_RETRY_MS] : [])
    expect(t.hand).not.toHaveBeenCalled()
    stop()
  })
})

describe("the app's adapter, until the hub method and a kept hub key exist", () => {
  it('answers not-supported, and proves no hub at an http address', async () => {
    expect(await callPassPort.ask({ callId: 'c-1', serverId: null })).toEqual({ status: 'not-supported' })
    expect(await hubProvedAt('http://hub.local', null)).toBe(false)
  })
})
