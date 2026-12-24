/** The id of a run on the hub (planning#1520): a UUID on every runtime, also one with no ready source of them. */
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { aiRequestId, isAiRequestId, uuidOfBytes, type AiRequestIdSources } from '../kit-ai-request-id.js'

/** What the hub's input asks of `requestId`. */
const HUB_ID = z.string().uuid()
const READY = '0b2f8a52-5f0e-4c58-9d1e-3f3a1c7e9a10'
const absent = (): never => {
  // What a browser on an insecure origin does: the method is not there.
  throw new TypeError('crypto.randomUUID is not a function')
}
const counting = (bytes: Uint8Array<ArrayBuffer>): void => bytes.forEach((_, index) => (bytes[index] = index * 17 + 3))
const sources = (over: Partial<AiRequestIdSources>): AiRequestIdSources => ({ uuids: [], fills: [], random: () => 0.5, ...over })

describe('the id of a run', () => {
  it('is the runtime’s own UUID where there is one', () => {
    expect(aiRequestId(sources({ uuids: [absent, () => READY] }))).toBe(READY)
  })

  it('is made from random bytes where no UUID can be had, and the hub takes it', () => {
    const made = aiRequestId(sources({ uuids: [absent, () => undefined, () => 'run-1'], fills: [counting] }))
    expect(HUB_ID.safeParse(made).success).toBe(true)
    expect(made).toBe('03142536-4758-497a-8b9c-adbecfe0f102')
  })

  it('falls through sources that throw or fill nothing, down to the last resort, and never throws', () => {
    let draws = 0
    const made = aiRequestId(
      sources({
        uuids: [absent],
        fills: [absent, () => undefined],
        random: () => {
          draws += 1
          return (draws * 37) % 100 / 100
        },
      }),
    )
    expect(draws).toBe(16)
    expect(HUB_ID.safeParse(made).success).toBe(true)
  })

  it('two ids of random bytes differ', () => {
    let seed = 1
    const fill = (bytes: Uint8Array<ArrayBuffer>): void => bytes.forEach((_, index) => (bytes[index] = (seed++ * 31 + index) & 0xff))
    expect(aiRequestId(sources({ fills: [fill] }))).not.toBe(aiRequestId(sources({ fills: [fill] })))
  })

  it('every byte pattern gives the layout the hub checks', () => {
    for (const byte of [0x00, 0xff, 0x5a, 0xa5]) {
      const made = uuidOfBytes(new Uint8Array(16).fill(byte))
      expect(HUB_ID.safeParse(made).success).toBe(true)
      expect(isAiRequestId(made)).toBe(true)
    }
    expect(isAiRequestId('run-1')).toBe(false)
  })
})
