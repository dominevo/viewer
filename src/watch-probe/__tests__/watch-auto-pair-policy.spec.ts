import { describe, expect, it } from 'vitest'
import {
  decideAutoPair,
  JUST_PAIRED_MS,
  parsePairingReport,
  parseStoredOutcome,
  parseWatchLink,
  RETRY_AFTER_FAILURE_MS,
  watchRowState,
  watchSignature,
  type AutoPairInput,
  type StoredOutcome,
} from '../watch-auto-pair-policy.js'

const HUB = 'https://hub.example.test'
const NOW = 10_000_000
const OTHER = 'https://other.example.test'

function input(overrides: Partial<AutoPairInput> = {}): AutoPairInput {
  return {
    connected: true,
    link: { activated: true, installed: true },
    report: { paired: false, hubBase: null, hubBases: [], unkeyedHubBases: [] },
    hubBases: [HUB],
    outcome: null,
    working: false,
    nowMs: NOW,
    awaitingReport: false,
    settledSignature: null,
    ...overrides,
  }
}

describe('parsing what the watch sent', () => {
  it('reads a pairing report and never carries a hub for an unpaired watch', () => {
    expect(parsePairingReport({ kind: 'watch-pair-state', paired: true, hubBase: HUB })).toEqual({ paired: true, hubBase: HUB, hubBases: [HUB], unkeyedHubBases: [] })
    expect(parsePairingReport({ kind: 'watch-pair-state', paired: false, hubBase: HUB })).toEqual({ paired: false, hubBase: null, hubBases: [], unkeyedHubBases: [] })
    expect(parsePairingReport({ kind: 'watch-pair-state', paired: true, hubBase: HUB, hubBases: [HUB, OTHER, 7, ''], unkeyedHubBases: [] })).toEqual({
      paired: true,
      hubBase: HUB,
      hubBases: [HUB, OTHER],
      unkeyedHubBases: [],
    })
    expect(parsePairingReport({ kind: 'watch-pair-state', paired: 'yes' })).toBeNull()
    expect(parsePairingReport({ kind: 'watch-state', paired: true })).toBeNull()
    expect(parsePairingReport(null)).toBeNull()
  })

  it('reads the link, and a native build without `activated` as activated', () => {
    expect(parseWatchLink({ kind: 'watch-state', installed: true, activated: false })).toEqual({ activated: false, installed: true })
    expect(parseWatchLink({ kind: 'watch-state', installed: true })).toEqual({ activated: true, installed: true })
    expect(parseWatchLink({ kind: 'watch-state', installed: 1 })).toEqual({ activated: true, installed: false })
    expect(parseWatchLink({ kind: 'watch-pair-state' })).toBeNull()
  })

  it('reads a stored outcome and refuses a damaged one', () => {
    const failed = { kind: 'failed', reason: 'too-many', atMs: 5, watchSignature: 'unpaired' }
    expect(parseStoredOutcome(JSON.stringify(failed))).toEqual(failed)
    expect(parseStoredOutcome(JSON.stringify({ kind: 'paired', atMs: 5 }))).toEqual({ kind: 'paired', atMs: 5 })
    expect(parseStoredOutcome(JSON.stringify({ ...failed, reason: 'nonsense' }))).toBeNull()
    expect(parseStoredOutcome('{')).toBeNull()
    expect(parseStoredOutcome(null)).toBeNull()
  })
})

describe('decideAutoPair', () => {
  it('pairs an unpaired watch when everything is in place', () => {
    expect(decideAutoPair(input())).toEqual({ pair: true })
  })

  it.each([
    ['no hub connection', { connected: false }, 'hub'],
    ['the session not activated', { link: { activated: false, installed: true } }, 'session'],
    ['the watch app not installed', { link: { activated: true, installed: false } }, 'watch-app'],
    ['a pairing already running', { working: true }, 'busy'],
  ] as const)('waits for %s', (_name, overrides, why) => {
    expect(decideAutoPair(input(overrides))).toEqual({ pair: false, why })
  })

  it('leaves a watch paired to this hub alone, whichever address it reports', () => {
    expect(decideAutoPair(input({ report: { paired: true, hubBase: `${HUB}/`, hubBases: [`${HUB}/`], unkeyedHubBases: [] } }))).toEqual({ pair: false, why: 'paired' })
  })

  it('pairs a watch paired to a different hub', () => {
    expect(decideAutoPair(input({ report: { paired: true, hubBase: 'https://other.example.test', hubBases: ['https://other.example.test'], unkeyedHubBases: [] } }))).toEqual({ pair: true })
  })

  it('treats an unknown watch as unpaired only without a recorded success for this hub', () => {
    expect(decideAutoPair(input({ report: null }))).toEqual({ pair: true })
    const recorded = { kind: 'paired', atMs: NOW - 10 * JUST_PAIRED_MS } as const
    expect(decideAutoPair(input({ report: null, outcome: recorded }))).toEqual({ pair: false, why: 'paired' })
  })

  it('does not trust an older unpaired report right after a success', () => {
    const outcome = { kind: 'paired', atMs: NOW - 1_000 } as const
    expect(decideAutoPair(input({ outcome }))).toEqual({ pair: false, why: 'just-paired' })
    expect(decideAutoPair(input({ outcome: { kind: 'paired', atMs: NOW - JUST_PAIRED_MS } }))).toEqual({ pair: true })
  })

  it('waits the cool-down after a failure, then tries again', () => {
    const failed = (ageMs: number) =>
      ({ kind: 'failed', reason: 'unreachable', atMs: NOW - ageMs, watchSignature: 'unpaired' }) as const
    expect(decideAutoPair(input({ outcome: failed(RETRY_AFTER_FAILURE_MS - 1) }))).toEqual({ pair: false, why: 'cooling-down' })
    expect(decideAutoPair(input({ outcome: failed(RETRY_AFTER_FAILURE_MS) }))).toEqual({ pair: true })
  })

  it.each(['too-many', 'not-registered'] as const)('stops after %s until what the watch reports changes', (reason) => {
    const outcome = { kind: 'failed', reason, atMs: NOW - 100 * RETRY_AFTER_FAILURE_MS, watchSignature: 'unpaired' } as const
    expect(decideAutoPair(input({ outcome }))).toEqual({ pair: false, why: 'stopped' })
    // The watch now reports another hub: the state changed, so it is tried again.
    expect(decideAutoPair(input({ outcome, report: { paired: true, hubBase: 'https://other.example.test', hubBases: ['https://other.example.test'], unkeyedHubBases: [] } }))).toEqual({ pair: true })
  })

  it('lets the person override the cool-down and a stop, but not a missing precondition', () => {
    const outcome = { kind: 'failed', reason: 'too-many', atMs: NOW, watchSignature: 'unpaired' } as const
    expect(decideAutoPair(input({ outcome }), true)).toEqual({ pair: true })
    expect(decideAutoPair(input({ outcome, report: { paired: true, hubBase: HUB, hubBases: [HUB], unkeyedHubBases: [] } }), true)).toEqual({ pair: true })
    expect(decideAutoPair(input({ outcome, connected: false }), true)).toEqual({ pair: false, why: 'hub' })
    expect(decideAutoPair(input({ working: true }), true)).toEqual({ pair: false, why: 'busy' })
  })
})

describe('a watch that holds several hubs (planning#1391)', () => {
  const heldA = { paired: true, hubBase: OTHER, hubBases: [OTHER], unkeyedHubBases: [] }

  it('pairs a hub the watch does not hold even though another hub is paired', () => {
    expect(decideAutoPair(input({ report: heldA }))).toEqual({ pair: true })
  })

  it('does not pair a hub the watch holds as a non-active record', () => {
    const report = { paired: true, hubBase: OTHER, hubBases: [OTHER, HUB], unkeyedHubBases: [] }
    expect(decideAutoPair(input({ report }))).toEqual({ pair: false, why: 'paired' })
  })

  it('changes the signature when a second hub is added', () => {
    expect(watchSignature({ ...heldA, hubBases: [OTHER, HUB], unkeyedHubBases: [] })).not.toBe(watchSignature(heldA))
  })
})

describe('a hub the watch holds without the phone id (planning#1391)', () => {
  const unkeyed = { paired: true, hubBase: HUB, hubBases: [HUB], unkeyedHubBases: [HUB] }
  const keyedOutcome: StoredOutcome = { kind: 'paired', atMs: NOW - 10 * JUST_PAIRED_MS, keyed: true }
  const oldOutcome: StoredOutcome = { kind: 'paired', atMs: NOW - 10 * JUST_PAIRED_MS }

  it('reads the unkeyed bases the watch reports, and an older watch reports none', () => {
    expect(parsePairingReport({ kind: 'watch-pair-state', paired: true, hubBase: HUB, hubBases: [HUB], unkeyedHubBases: [HUB, 3] })?.unkeyedHubBases).toEqual([HUB])
    expect(parsePairingReport({ kind: 'watch-pair-state', paired: true, hubBase: HUB })?.unkeyedHubBases).toEqual([])
  })

  it('pairs it once more, even though the watch holds it', () => {
    expect(decideAutoPair(input({ report: unkeyed, outcome: oldOutcome }))).toEqual({ pair: true })
    expect(decideAutoPair(input({ report: unkeyed }))).toEqual({ pair: true })
  })

  it('does not repeat after a pairing this phone made with the id handed over', () => {
    expect(decideAutoPair(input({ report: unkeyed, outcome: keyedOutcome }))).toEqual({ pair: false, why: 'paired' })
  })

  it('leaves a hub that has its key, and a hub the phone is not connected to, alone', () => {
    expect(decideAutoPair(input({ report: { ...unkeyed, unkeyedHubBases: [] }, outcome: oldOutcome }))).toEqual({ pair: false, why: 'paired' })
    expect(decideAutoPair(input({ report: { ...unkeyed, unkeyedHubBases: [OTHER] }, outcome: oldOutcome }))).toEqual({ pair: false, why: 'paired' })
    expect(decideAutoPair(input({ report: unkeyed, connected: false }))).toEqual({ pair: false, why: 'hub' })
  })

  it('follows the ordinary cool-down after a failure instead of looping', () => {
    const failed: StoredOutcome = { kind: 'failed', reason: 'failed', atMs: NOW - 1000, watchSignature: watchSignature(unkeyed) }
    expect(decideAutoPair(input({ report: unkeyed, outcome: failed }))).toEqual({ pair: false, why: 'cooling-down' })
  })
})

describe('watchSignature', () => {
  it('tells unknown, unpaired and paired-to-a-hub apart', () => {
    expect(watchSignature(null)).toBe('unknown')
    expect(watchSignature({ paired: false, hubBase: null, hubBases: [], unkeyedHubBases: [] })).toBe('unpaired')
    expect(watchSignature({ paired: true, hubBase: `${HUB}/path`, hubBases: [`${HUB}/path`], unkeyedHubBases: [] })).toBe(`paired:${HUB}:${HUB}:`)
  })
})

describe('watchRowState', () => {
  const base = { ...input(), failure: null }

  it('is hidden until a watch with the app is known', () => {
    expect(watchRowState({ ...base, link: { activated: true, installed: false } })).toEqual({ kind: 'hidden' })
  })

  it('shows working, paired, the failure and waiting', () => {
    expect(watchRowState({ ...base, working: true })).toEqual({ kind: 'working' })
    expect(watchRowState({ ...base, report: { paired: true, hubBase: HUB, hubBases: [HUB], unkeyedHubBases: [] } })).toEqual({ kind: 'paired' })
    expect(watchRowState({ ...base, failure: 'too-many' })).toEqual({ kind: 'failed', reason: 'too-many' })
    const stored = { kind: 'failed', reason: 'expired', atMs: 1, watchSignature: 'unpaired' } as const
    expect(watchRowState({ ...base, outcome: stored })).toEqual({ kind: 'failed', reason: 'expired' })
    expect(watchRowState(base)).toEqual({ kind: 'waiting' })
    // The watch's own report of a pairing just made may still be on its way.
    expect(watchRowState({ ...base, outcome: { kind: 'paired', atMs: NOW - 1_000 } })).toEqual({ kind: 'paired' })
  })
})

describe('decideAutoPair: unknown report and settled report', () => {
  it('holds while the first report is awaited, and pairs once the grace is over', () => {
    expect(decideAutoPair(input({ report: null, awaitingReport: true }))).toEqual({ pair: false, why: 'awaiting-report' })
    expect(decideAutoPair(input({ report: null, awaitingReport: false }))).toEqual({ pair: true })
  })

  it('holds a watch that keeps reporting the word it reported after this run paired it', () => {
    const report = { paired: true, hubBase: 'https://other.example.test', hubBases: ['https://other.example.test'], unkeyedHubBases: [] }
    const outcome = { kind: 'paired' as const, atMs: NOW - JUST_PAIRED_MS - 1 }
    expect(decideAutoPair(input({ report, outcome }))).toEqual({ pair: true })
    expect(decideAutoPair(input({ report, outcome, settledSignature: watchSignature(report) }))).toEqual({
      pair: false,
      why: 'paired',
    })
  })
})
