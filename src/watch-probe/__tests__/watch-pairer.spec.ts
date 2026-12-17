import { describe, expect, it, vi } from 'vitest'
import { RETRY_AFTER_FAILURE_MS, type StoredOutcome, type WatchRowState } from '../watch-auto-pair-policy.js'
import { createWatchPairer, type WatchPairerDeps } from '../watch-pairer.js'
import type { PairingStatus } from '../watch-pairing.js'

const HUB = 'https://hub.example.test'
const READY = { hub: 'hub-1', connected: true, hubBases: [HUB] }
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve()
}

interface Harness {
  readonly deps: WatchPairerDeps
  readonly run: ReturnType<typeof vi.fn<() => Promise<PairingStatus>>>
  readonly saved: StoredOutcome[]
  readonly rows: WatchRowState[]
  clock: number
}

function harness(stored: StoredOutcome | null = null, status: PairingStatus = { kind: 'paired' }): Harness {
  const saved: StoredOutcome[] = []
  const rows: WatchRowState[] = []
  const run = vi.fn<() => Promise<PairingStatus>>(async () => status)
  const h: Harness = {
    saved,
    rows,
    run,
    clock: 5_000_000,
    deps: {
      run,
      loadOutcome: async () => stored,
      saveOutcome: (_hub, outcome) => void saved.push(outcome),
      now: () => h.clock,
      info: vi.fn(),
      onChange: (row) => void rows.push(row),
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
    expect(h.saved).toEqual([{ kind: 'paired', atMs: h.clock }])
    expect(h.rows.at(-1)).toEqual({ kind: 'paired' })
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
