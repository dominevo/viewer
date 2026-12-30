/**
 * @vitest-environment node
 *
 * The pass of an answered call: asked for by the signed-in app only when native says it needs one (planning#1756).
 */
import { describe, expect, it, vi } from 'vitest'

import { keepCallPass, PASS_RETRY_MS, PASS_TRIES, type CallPassAnswer, type CallPassKeeping, type HubProofWord } from '../call-pass.js'
import { callPassPort, hubProofAt } from '../call-pass-adapter.js'

const CALL = { callId: 'c-1', deviceId: 7, serverId: 'srv' }
type Granted = Extract<CallPassAnswer, { readonly status: 'ok' }>
const PASS: Granted = { status: 'ok', deviceId: 7, talk: true, token: 'pass-token', expiresAt: 600_000, hubBase: 'https://public.example' }

const next = <T>(list: T[]): T => (list.length > 1 ? (list.shift() as T) : (list[0] as T))
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

function setup(options: { answers?: CallPassAnswer[]; addresses?: (string | null)[]; proofs?: HubProofWord[]; people?: number[] } = {}) {
  const people = [...(options.people ?? [1])]
  const answers = [...(options.answers ?? [PASS])]
  const addresses = [...(options.addresses ?? ['https://hub.example'])]
  const proofs = [...(options.proofs ?? (['no-key'] as HubProofWord[]))]
  const slept: number[] = []
  const ask = vi.fn(async () => next(answers))
  const hand = vi.fn<CallPassKeeping['hand']>(async () => null)
  const proof = vi.fn(async () => next(proofs))
  const notSupported = vi.fn()
  const ports: CallPassKeeping = {
    port: { ask },
    address: () => next(addresses),
    person: () => next(people),
    proof,
    hand,
    now: () => 0,
    // Every wait is over at the next turn of the loop.
    sleep: async (ms) => {
      slept.push(ms)
    },
    warn: vi.fn(),
    notSupported,
  }
  return { ports, ask, hand, proof, slept, notSupported, keeping: keepCallPass(CALL, ports) }
}

/** An ask that waits for the spec to answer it. */
function held(t: ReturnType<typeof setup>): (answer: CallPassAnswer) => Promise<void> {
  const waiting: Array<(answer: CallPassAnswer) => void> = []
  t.ask.mockImplementation(() => new Promise((resolve) => waiting.push(resolve)))
  return async (answer) => {
    waiting.shift()?.(answer)
    await settle()
  }
}

describe('the pass of a call', () => {
  it('is not asked for until native needs one, then handed with how long it lives, and no timer renews it', async () => {
    const t = setup()
    await settle()
    expect(t.ask).not.toHaveBeenCalled()
    t.keeping.need(false)
    t.keeping.need(true)
    await settle()
    expect(t.ask.mock.calls).toEqual([[{ callId: 'c-1', serverId: 'srv' }]])
    expect(t.hand.mock.calls).toEqual([['c-1', 'https://hub.example', 'pass-token', 7, 600_000]])
    expect(t.slept).toEqual([])
    t.keeping.need(true)
    await settle()
    expect(t.ask).toHaveBeenCalledTimes(1)
  })

  it('a need that goes and comes back is asked again', async () => {
    const t = setup()
    t.keeping.need(true)
    await settle()
    t.keeping.need(false)
    t.keeping.need(true)
    await settle()
    expect(t.hand).toHaveBeenCalledTimes(2)
  })

  it('a need that flaps while asking causes one ask', async () => {
    const t = setup()
    const answer = held(t)
    t.keeping.need(true)
    await settle()
    t.keeping.need(false)
    t.keeping.need(true)
    await settle()
    expect(t.ask).toHaveBeenCalledTimes(1)
    await answer(PASS)
    expect(t.hand).toHaveBeenCalledTimes(1)
  })

  it('a need that comes back while the pass is being handed is asked again', async () => {
    const t = setup({ answers: [PASS, { ...PASS, token: 'second' }] })
    const taken: Array<(refusal: string | null) => void> = []
    t.hand.mockImplementationOnce(() => new Promise((resolve) => taken.push(resolve)))
    t.keeping.need(true)
    await settle()
    // Native took it, then found it refused, before its answer to the hand reached JS.
    t.keeping.need(false)
    t.keeping.need(true)
    taken[0]?.(null)
    await settle()
    expect(t.ask).toHaveBeenCalledTimes(2)
    expect(t.hand.mock.calls.map((call) => call[2])).toEqual(['pass-token', 'second'])
  })

  it('hands nothing that is not wanted any more: native served itself while the app asked', async () => {
    const t = setup()
    const answer = held(t)
    t.keeping.need(true)
    await settle()
    t.keeping.need(false)
    await answer(PASS)
    expect(t.hand).not.toHaveBeenCalled()
  })

  it('the call ends while asking: nothing is handed, and nothing is asked after it', async () => {
    const t = setup()
    const answer = held(t)
    t.keeping.need(true)
    await settle()
    t.keeping.stop()
    await answer(PASS)
    t.keeping.need(true)
    await settle()
    expect(t.hand).not.toHaveBeenCalled()
    expect(t.ask).toHaveBeenCalledTimes(1)
  })

  it('waits while the server switch is still connecting', async () => {
    const t = setup({ addresses: [null, null, 'https://hub.example'] })
    t.keeping.need(true)
    await settle()
    expect(t.slept).toEqual([PASS_RETRY_MS, PASS_RETRY_MS])
    expect(t.hand).toHaveBeenCalledTimes(1)
  })

  it('the app moves from one address to another between asking and handing: that pass is dropped and asked anew', async () => {
    const t = setup({ addresses: ['http://a.local', 'http://b.local'], answers: [PASS, { ...PASS, token: 'of-b' }] })
    t.keeping.need(true)
    await settle()
    expect(t.ask).toHaveBeenCalledTimes(2)
    expect(t.hand.mock.calls).toEqual([['c-1', 'http://b.local', 'of-b', 7, 600_000]])
  })

  it('another person signs in between the ask and the answer: that pass is dropped and asked anew', async () => {
    const t = setup({ people: [1, 2], answers: [PASS, { ...PASS, token: 'of-the-next' }] })
    t.keeping.need(true)
    await settle()
    expect(t.hand.mock.calls.map((call) => call[2])).toEqual(['of-the-next'])
  })

  it.each<[string, number]>([
    ['past', -1],
    ['now', 0],
    ['not whole', 600_000.5],
    ['not a number', Number.NaN],
    ['without end', Number.POSITIVE_INFINITY],
  ])('an end that is %s counts as no pass: asked again a bounded number of times', async (_name, expiresAt) => {
    const t = setup({ answers: [{ ...PASS, expiresAt }] })
    t.keeping.need(true)
    await settle()
    expect(t.hand).not.toHaveBeenCalled()
    expect(t.ask).toHaveBeenCalledTimes(PASS_TRIES)
  })

  it('a far end is held to an hour', async () => {
    const t = setup({ answers: [{ ...PASS, expiresAt: Number.MAX_SAFE_INTEGER }] })
    t.keeping.need(true)
    await settle()
    expect(t.hand.mock.calls.map((call) => call[4])).toEqual([3_600_000])
  })

  it('a pass refused for another camera is logged with the word and without the pass', async () => {
    const t = setup()
    t.hand.mockResolvedValue('camera')
    t.keeping.need(true)
    await settle()
    const warned = vi.mocked(t.ports.warn).mock.calls
    expect(warned).toEqual([['call pass: not taken', { tags: { deviceId: 7 }, reason: 'camera' }]])
    expect(JSON.stringify(warned)).not.toContain('pass-token')
  })

  it('over http with no kept hub key is handed for the address it was asked on, never for another', async () => {
    const t = setup({ addresses: ['http://192.168.1.5'] })
    t.keeping.need(true)
    await settle()
    expect(t.hand.mock.calls).toEqual([['c-1', 'http://192.168.1.5', 'pass-token', 7, 600_000]])
  })

  it('over https no proof is asked', async () => {
    const t = setup({ proofs: ['failed'] })
    t.keeping.need(true)
    await settle()
    expect(t.proof).not.toHaveBeenCalled()
    expect(t.hand).toHaveBeenCalledTimes(1)
  })

  it('over http a known key whose proof fails: nothing is asked, nothing handed', async () => {
    const t = setup({ addresses: ['http://hub.local'], proofs: ['failed'] })
    t.keeping.need(true)
    await settle()
    expect(t.proof).toHaveBeenCalledWith('http://hub.local', 'srv')
    expect(t.ask).not.toHaveBeenCalled()
    expect(t.hand).not.toHaveBeenCalled()
  })

  it('over http a proof that fails after the asking hands nothing', async () => {
    const t = setup({ addresses: ['http://hub.local'], proofs: ['proved', 'failed'] })
    t.keeping.need(true)
    await settle()
    expect(t.ask).toHaveBeenCalledTimes(1)
    expect(t.hand).not.toHaveBeenCalled()
  })

  it.each<CallPassAnswer>([
    { status: 'refused', reason: 'unknown' },
    { status: 'refused', reason: 'no-access' },
    { status: 'refused', reason: 'camera-gone' },
    { status: 'refused', reason: 'camera-disabled' },
  ])('%j ends the asking for the whole call', async (answer) => {
    const t = setup({ answers: [answer] })
    t.keeping.need(true)
    await settle()
    t.keeping.need(false)
    t.keeping.need(true)
    await settle()
    expect(t.ask).toHaveBeenCalledTimes(1)
    expect(t.hand).not.toHaveBeenCalled()
    expect(t.notSupported).not.toHaveBeenCalled()
  })

  it.each<CallPassAnswer>([{ status: 'refused', reason: 'unavailable' }, { status: 'unreachable' }])(
    '%j is asked again, a bounded number of times',
    async (answer) => {
      const t = setup({ answers: [answer] })
      t.keeping.need(true)
      await settle()
      expect(t.ask).toHaveBeenCalledTimes(PASS_TRIES)
      expect(t.slept).toEqual(new Array(PASS_TRIES - 1).fill(PASS_RETRY_MS))
      t.keeping.need(false)
      t.keeping.need(true)
      await settle()
      expect(t.ask).toHaveBeenCalledTimes(PASS_TRIES * 2)
    },
  )

  it('a hub without the method is said once and not asked again', async () => {
    const t = setup({ answers: [{ status: 'not-supported' }] })
    t.keeping.need(true)
    await settle()
    t.keeping.need(false)
    t.keeping.need(true)
    await settle()
    expect(t.ask).toHaveBeenCalledTimes(1)
    expect(t.notSupported).toHaveBeenCalledTimes(1)
  })

  it('a pass native does not take ends the asking', async () => {
    const t = setup()
    t.hand.mockResolvedValue('host')
    t.keeping.need(true)
    await settle()
    t.keeping.need(false)
    t.keeping.need(true)
    await settle()
    expect(t.ask).toHaveBeenCalledTimes(1)
  })

  it('an ask that throws does not leave the keeping stuck', async () => {
    const t = setup()
    t.ask.mockRejectedValueOnce(new Error('boom'))
    t.keeping.need(true)
    await settle()
    t.keeping.need(false)
    t.keeping.need(true)
    await settle()
    expect(t.hand).toHaveBeenCalledTimes(1)
  })
})

describe("the app's adapter, until the hub method and a kept hub key exist", () => {
  it('answers not-supported, and knows no hub key at any address', async () => {
    expect(await callPassPort.ask({ callId: 'c-1', serverId: null })).toEqual({ status: 'not-supported' })
    expect(await hubProofAt('http://hub.local', null)).toBe('no-key')
  })
})
