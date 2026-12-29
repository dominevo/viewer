import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createHubNonces, HUB_NONCE_LIFE_MS, type HubNonces } from '../nonce.js'

function setup(): { readonly nonces: HubNonces; advance(ms: number): void } {
  let time = 5_000
  const nonces = createHubNonces({ randomBytes: (length) => new Uint8Array(randomBytes(length)), monotonicNow: () => time })
  return { nonces, advance: (ms) => { time += ms } }
}

describe('hub nonces', () => {
  it('writes 32 random bytes as base64url without padding', () => {
    const asked: number[] = []
    const nonces = createHubNonces({
      randomBytes: (length) => { asked.push(length); return Uint8Array.from({ length }, (_, i) => i) },
      monotonicNow: () => 0,
    })
    expect(nonces.issue()).toBe('AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8')
    expect(asked).toEqual([32])
  })

  it('gives every request its own', () => {
    const { nonces } = setup()
    expect(new Set(Array.from({ length: 200 }, () => nonces.issue())).size).toBe(200)
  })

  it('is used once', () => {
    const { nonces } = setup()
    const nonce = nonces.issue()
    expect(nonces.take(nonce)).toBe(true)
    expect(nonces.take(nonce)).toBe(false)
  })

  it('takes one and leaves the others', () => {
    const { nonces } = setup()
    const [first, second] = [nonces.issue(), nonces.issue()]
    expect(nonces.take(second)).toBe(true)
    expect(nonces.take(first)).toBe(true)
  })

  it('does not know a nonce it did not make', () => {
    const { nonces } = setup()
    nonces.issue()
    expect(nonces.take('AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8')).toBe(false)
    expect(nonces.take('')).toBe(false)
  })

  it('is dropped when its few seconds are over', () => {
    const { nonces, advance } = setup()
    const [early, late] = [nonces.issue(), nonces.issue()]
    advance(HUB_NONCE_LIFE_MS - 1)
    expect(nonces.take(early)).toBe(true)
    advance(1)
    expect(nonces.take(late)).toBe(false)
  })

  it('keeps none that nobody asked for again', () => {
    const { nonces, advance } = setup()
    for (let i = 0; i < 50; i += 1) nonces.issue()
    expect(nonces.waiting()).toBe(50)
    advance(HUB_NONCE_LIFE_MS)
    nonces.issue()
    expect(nonces.waiting()).toBe(1)
  })

  it('refuses a random source that gives another length, or the same bytes again', () => {
    const short = createHubNonces({ randomBytes: () => new Uint8Array(31), monotonicNow: () => 0 })
    expect(() => short.issue()).toThrow('random')
    const stuck = createHubNonces({ randomBytes: (length) => new Uint8Array(length), monotonicNow: () => 0 })
    stuck.issue()
    expect(() => stuck.issue()).toThrow('random')
  })
})
