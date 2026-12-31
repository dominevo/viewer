/**
 * The two Swift files of the ring are compiled by no test: what hands `RingBarrier` to the decisions is read here
 * (planning#1756).
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

describe('the iOS call push handler', () => {
  const center = read('../../ios/Module/RingCallCenter.swift')

  it('asks the barrier of the slot that opened the push, for the doorbell and the walkie alike', () => {
    expect(center).toContain('let mayRing = RingBarrier().mayRing(openedBy)')
    expect(center).toContain('return handleWalkie(wake, mayRing: mayRing,')
    expect(center).toContain('RingDecision.decide(parsed, liveCalls: Set(rings.keys), mayRing: mayRing)')
    expect(center).toMatch(/WalkieCallDecision\.decide\([^)]*\)[^\n]*\n?[^\n]*mayRing: mayRing\)/)
  })

  it('never stops asking for call pushes', () => {
    expect(center).not.toMatch(/desiredPushTypes = \[\]/)
  })

  it('takes the setting from JavaScript by hub key', () => {
    const module = read('../../ios/Module/RingModule.swift')
    expect(module).toContain('AsyncFunction("setRingAllowed")')
    // What the two arguments mean is `RingBarrier.setAllowed`, which the Swift tests run.
    expect(module).toContain('RingBarrier().setAllowed(allowed, hubKey: hubKey)')
  })
})
