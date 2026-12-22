import { describe, expect, it, vi } from 'vitest'
import { JUST_PAIRED_MS, RETRY_AFTER_FAILURE_MS, type StoredOutcome, type WatchRowState } from '../watch-auto-pair-policy.js'
import { createWatchPairer, type WatchPairerDeps } from '../watch-pairer.js'
import type { PairingStatus } from '../watch-pairing.js'

const HUB = 'https://hub.example.test'
const READY = { hub: 'hub-1', connected: true, getHubBases: () => [HUB] }
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve()
}

interface Harness {
  readonly deps: WatchPairerDeps
  readonly run: ReturnType<typeof vi.fn<(hub: string) => Promise<PairingStatus>>>
  readonly saved: StoredOutcome[]
  readonly paired: number[]
  readonly rows: WatchRowState[]
  /** Pending grace timers; `fireTimers` runs them once (bounded, no re-arming loop). */
  readonly timers: Array<() => void>
  clock: number
}

function fireTimers(h: Harness): void {
  const due = h.timers.splice(0)
  for (const fn of due) fn()
}

function harness(stored: StoredOutcome | null = null, status: PairingStatus = { kind: 'paired' }): Harness {
  const saved: StoredOutcome[] = []
  const rows: WatchRowState[] = []
  const timers: Array<() => void> = []
  const paired: number[] = []
  const run = vi.fn<(hub: string) => Promise<PairingStatus>>(async () => status)
  const h: Harness = {
    saved,
    paired,
    rows,
    run,
    timers,
    clock: 5_000_000,
    deps: {
      run,
      startTimer: (fn) => {
        timers.push(fn)
        return () => void timers.splice(timers.indexOf(fn), 1)
      },
      loadOutcome: async () => stored,
      saveOutcome: (_hub, outcome) => void saved.push(outcome),
      now: () => h.clock,
      info: vi.fn(),
      onChange: (row) => void rows.push(row),
      onPaired: () => void paired.push(h.clock),
    },
  }
  return h
}

const watchReady = { kind: 'watch-state', installed: true, activated: true }
const unpaired = { kind: 'watch-pair-state', paired: false }

async function ready(h: Harness) {
  const pairer = createWatchPairer(h.deps)
  pairer.setInputs(READY)
  await flush()
  // The report comes before the link, as the phone's native side delivers them.
  pairer.receive(unpaired)
  pairer.receive(watchReady)
  await flush()
  return pairer
}

describe('createWatchPairer', () => {
  it('pairs an unpaired watch once everything is in place, and records the success', async () => {
    const h = harness()
    await ready(h)
    expect(h.run).toHaveBeenCalledTimes(1)
    expect(h.saved).toEqual([{ kind: 'paired', atMs: h.clock, keyed: true }])
    expect(h.rows.at(-1)).toEqual({ kind: 'paired' })
  })

  it('pairs hub B with the key of hub B while the watch holds hub A', async () => {
    const h = harness()
    const pairer = createWatchPairer(h.deps)
    await flush()
    pairer.receive({ kind: 'watch-pair-state', paired: true, hubBase: 'https://other.example.test', hubBases: ['https://other.example.test'] })
    pairer.receive(watchReady)
    pairer.setInputs(READY)
    await flush()
    expect(h.run).toHaveBeenCalledTimes(1)
    expect(h.run).toHaveBeenCalledWith('hub-1')
  })

  it('does nothing before the stored outcome of the hub is read', async () => {
    const h = harness()
    const pairer = createWatchPairer(h.deps)
    pairer.receive(watchReady)
    pairer.receive(unpaired)
    pairer.setInputs(READY)
    expect(h.run).not.toHaveBeenCalled()
    await flush()
    expect(h.run).toHaveBeenCalledTimes(1)
  })

  it('never runs two pairings at once', async () => {
    const h = harness()
    let finish: (status: PairingStatus) => void = () => {}
    h.run.mockImplementation(() => new Promise<PairingStatus>((resolve) => (finish = resolve)))
    const pairer = await ready(h)
    pairer.receive(unpaired)
    pairer.foreground()
    pairer.pairAgain()
    expect(h.run).toHaveBeenCalledTimes(1)
    expect(h.rows.at(-1)).toEqual({ kind: 'working' })
    finish({ kind: 'paired' })
    await flush()
  })

  it('waits out the cool-down after a failure and retries on the next foreground after it', async () => {
    const h = harness(null, { kind: 'failed', reason: 'unreachable' })
    const pairer = await ready(h)
    expect(h.run).toHaveBeenCalledTimes(1)
    expect(h.rows.at(-1)).toEqual({ kind: 'failed', reason: 'unreachable' })
    pairer.foreground()
    await flush()
    expect(h.run).toHaveBeenCalledTimes(1)
    h.clock += RETRY_AFTER_FAILURE_MS
    pairer.foreground()
    await flush()
    expect(h.run).toHaveBeenCalledTimes(2)
  })

  it('tells the favourites sync once per successful pairing, never for a failure', async () => {
    const ok = harness()
    await ready(ok)
    expect(ok.paired).toHaveLength(1)
    const failed = harness(null, { kind: 'failed', reason: 'unreachable' })
    await ready(failed)
    expect(failed.run).toHaveBeenCalledTimes(1)
    expect(failed.paired).toHaveLength(0)
  })

  it('pairs a hub held without its key once, and does not loop on the same report', async () => {
    const h = harness({ kind: 'paired', atMs: 1 })
    const pairer = createWatchPairer(h.deps)
    pairer.setInputs(READY)
    await flush()
    const unkeyed = { kind: 'watch-pair-state', paired: true, hubBase: HUB, hubBases: [HUB], unkeyedHubBases: [HUB] }
    pairer.receive(unkeyed)
    pairer.receive(watchReady)
    await flush()
    expect(h.run).toHaveBeenCalledTimes(1)
    h.clock += 100 * RETRY_AFTER_FAILURE_MS
    pairer.receive(unkeyed)
    pairer.foreground()
    await flush()
    expect(h.run).toHaveBeenCalledTimes(1)
  })

  it('stops retrying after too-many until the watch reports something else', async () => {
    const h = harness(null, { kind: 'failed', reason: 'too-many' })
    const pairer = await ready(h)
    h.clock += 100 * RETRY_AFTER_FAILURE_MS
    pairer.foreground()
    await flush()
    expect(h.run).toHaveBeenCalledTimes(1)
    pairer.receive({ kind: 'watch-pair-state', paired: true, hubBase: 'https://other.example.test' })
    await flush()
    expect(h.run).toHaveBeenCalledTimes(2)
  })

  it('"Pair again" goes through a stop and a cool-down', async () => {
    const h = harness(null, { kind: 'failed', reason: 'too-many' })
    const pairer = await ready(h)
    pairer.pairAgain()
    await flush()
    expect(h.run).toHaveBeenCalledTimes(2)
  })

  it('leaves a watch that is already paired to this hub alone', async () => {
    const h = harness()
    const pairer = createWatchPairer(h.deps)
    pairer.setInputs(READY)
    await flush()
    pairer.receive({ kind: 'watch-pair-state', paired: true, hubBase: HUB })
    pairer.receive(watchReady)
    await flush()
    expect(h.run).not.toHaveBeenCalled()
    expect(h.rows.at(-1)).toEqual({ kind: 'paired' })
  })

  it('treats an unknown watch as paired when this install already paired it with this hub', async () => {
    const h = harness({ kind: 'paired', atMs: 1 })
    const pairer = createWatchPairer(h.deps)
    pairer.setInputs(READY)
    await flush()
    pairer.receive(watchReady)
    await flush()
    expect(h.run).not.toHaveBeenCalled()
  })

  it('does not pair while disconnected, and does once the connection is back', async () => {
    const h = harness()
    const pairer = createWatchPairer(h.deps)
    pairer.setInputs({ ...READY, connected: false })
    await flush()
    pairer.receive(watchReady)
    pairer.receive(unpaired)
    expect(h.run).not.toHaveBeenCalled()
    pairer.setInputs(READY)
    await flush()
    expect(h.run).toHaveBeenCalledTimes(1)
  })

  it('does not re-pair after 2 minutes when the watch reports an origin outside the bases, unless the report changes', async () => {
    const h = harness()
    const pairer = await ready(h)
    expect(h.run).toHaveBeenCalledTimes(1)
    pairer.receive({ kind: 'watch-pair-state', paired: true, hubBase: 'https://other.example.test' })
    h.clock += JUST_PAIRED_MS + 1
    pairer.foreground()
    pairer.receive(watchReady)
    await flush()
    expect(h.run).toHaveBeenCalledTimes(1)
    pairer.receive(unpaired)
    await flush()
    expect(h.run).toHaveBeenCalledTimes(2)
  })

  it('reads the hub addresses at each evaluation, not once', async () => {
    const h = harness({ kind: 'paired', atMs: 5_000_000 })
    let bases = [HUB]
    const pairer = createWatchPairer(h.deps)
    pairer.setInputs({ ...READY, getHubBases: () => bases })
    await flush()
    pairer.receive(watchReady)
    pairer.receive({ kind: 'watch-pair-state', paired: true, hubBase: 'https://other.example.test' })
    bases = [HUB, 'https://other.example.test']
    h.clock += JUST_PAIRED_MS + 1
    pairer.foreground()
    await flush()
    expect(h.run).not.toHaveBeenCalled()
  })

  it('waits for the first watch report before treating the watch as unknown: a report within the grace wins', async () => {
    const h = harness()
    const pairer = createWatchPairer(h.deps)
    pairer.setInputs(READY)
    await flush()
    pairer.receive(watchReady)
    await flush()
    expect(h.run).not.toHaveBeenCalled()
    pairer.receive({ kind: 'watch-pair-state', paired: true, hubBase: HUB })
    fireTimers(h)
    await flush()
    expect(h.run).not.toHaveBeenCalled()
  })

  it('pairs once after the grace when the watch never reports', async () => {
    const h = harness()
    const pairer = createWatchPairer(h.deps)
    pairer.setInputs(READY)
    await flush()
    pairer.receive(watchReady)
    await flush()
    expect(h.timers).toHaveLength(1)
    fireTimers(h)
    await flush()
    expect(h.run).toHaveBeenCalledTimes(1)
    fireTimers(h)
    pairer.foreground()
    await flush()
    expect(h.run).toHaveBeenCalledTimes(1)
  })

  it('maps a throwing run to a failed outcome, never leaving it working', async () => {
    const h = harness()
    h.run.mockRejectedValue(new Error('boom'))
    await ready(h)
    expect(h.rows.at(-1)).toEqual({ kind: 'failed', reason: 'failed' })
    expect(h.saved).toEqual([expect.objectContaining({ kind: 'failed', reason: 'failed' })])
  })

  it('cools down after a run that ends idle instead of firing again at once', async () => {
    const h = harness(null, { kind: 'idle' })
    const pairer = await ready(h)
    pairer.foreground()
    await flush()
    expect(h.run).toHaveBeenCalledTimes(1)
    expect(h.saved).toEqual([expect.objectContaining({ kind: 'failed' })])
  })

  it('reads the outcome of the new hub when the hub changes', async () => {
    const h = harness()
    const pairer = await ready(h)
    expect(h.run).toHaveBeenCalledTimes(1)
    h.clock += 100 * RETRY_AFTER_FAILURE_MS
    pairer.setInputs({ ...READY, hub: 'hub-2' })
    await flush()
    expect(h.run).toHaveBeenCalledTimes(2)
  })
})

describe('createWatchPairer holds', () => {
  it('logs why it is holding once, when the reason changes, never on every evaluation', async () => {
    const h = harness()
    const pairer = createWatchPairer(h.deps)
    pairer.setInputs(READY)
    await flush()
    pairer.foreground()
    pairer.foreground()
    pairer.setLink({ activated: false, installed: false })
    pairer.setLink({ activated: true, installed: false })
    pairer.foreground()
    const lines = vi.mocked(h.deps.info).mock.calls.map(([message]) => message)
    expect(lines).toEqual(['holding session', 'holding watch-app'])
  })
})
