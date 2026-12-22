/**
 * Runs the Apple Watch pairing by itself (planning#1242): feeds what the phone knows into the policy and, when it says
 * pair, runs ONE pairing. Plain TypeScript with injected effects, so "never two at once", the cool-down and "the first
 * pairing was a manual one" are testable without React or the native module.
 *
 * It evaluates when something it depends on changes (hub, connection, watch link, the watch's report, a finished
 * attempt) and when the app comes to the foreground. There is no timer: a failed attempt is retried at the first
 * evaluation after the cool-down, which in practice is the next foreground.
 */
import {
  decideAutoPair,
  parsePairingReport,
  parseWatchLink,
  REPORT_GRACE_MS,
  watchRowState,
  watchSignature,
  type AutoPairInput,
  type StoredOutcome,
  type WatchLink,
  type WatchPairingReport,
  type WatchRowState,
} from './watch-auto-pair-policy.js'
import type { PairingFailure, PairingStatus } from './watch-pairing.js'

export interface WatchPairerInputs {
  /** The hub's id on this install, or null while signed out. */
  readonly hub: string | null
  /** Connected with a session. */
  readonly connected: boolean
  /** Read at every evaluation, never captured: the addresses the hub is reached at change while the app runs. */
  readonly getHubBases: () => readonly string[]
}

export interface WatchPairerDeps {
  /** One pairing, start to end (`runWatchPairing` wired to the live connection). Always resolves. */
  readonly run: (hub: string) => Promise<PairingStatus>
  readonly loadOutcome: (hub: string) => Promise<StoredOutcome | null>
  readonly saveOutcome: (hub: string, outcome: StoredOutcome) => void
  readonly now: () => number
  /** Runs `fn` once after `ms`; returns the cancel. */
  readonly startTimer: (fn: () => void, ms: number) => () => void
  /** One line per attempt and outcome; never the grant. */
  readonly info: (message: string) => void
  readonly onChange: (row: WatchRowState) => void
  /** Called once per successful pairing (never for a failure): the phone then sends that hub's favourites. */
  readonly onPaired?: () => void
}

export interface WatchPairer {
  readonly setInputs: (inputs: WatchPairerInputs) => void
  readonly setLink: (link: WatchLink) => void
  /** What the watch sent (its link state or pairing report); anything else is ignored. */
  readonly receive: (body: unknown) => void
  readonly foreground: () => void
  /** The person asked: pairs now whatever the cool-down says. */
  readonly pairAgain: () => void
  readonly dispose: () => void
}

const NO_LINK: WatchLink = { activated: false, installed: false }

export function createWatchPairer(deps: WatchPairerDeps): WatchPairer {
  let inputs: WatchPairerInputs = { hub: null, connected: false, getHubBases: () => [] }
  // The watch's first report gets a bounded grace after the link is up; silence after it means unknown-and-unpaired.
  let grace: 'idle' | 'running' | 'over' = 'idle'
  let cancelGrace: (() => void) | null = null
  // Set by this run's own successful pairing; the first report after it is what "the same word again" is compared to.
  let pairedThisRun = false
  let settledSignature: string | null = null
  let link: WatchLink = NO_LINK
  let report: WatchPairingReport | null = null
  let outcome: StoredOutcome | null = null
  // The outcome of `hub` has been read; until then nothing is decided (a stored success must not be missed).
  let loadedFor: string | null = null
  let working = false
  let failure: PairingFailure | null = null
  let disposed = false
  // The reason of the last logged hold; null after a decision to pair, so a later hold is told again.
  let lastHold: string | null = null

  const snapshot = (): AutoPairInput => ({
    nowMs: deps.now(),
    connected: inputs.connected && inputs.hub !== null,
    link,
    report,
    hubBases: inputs.getHubBases(),
    outcome,
    working,
    awaitingReport: grace !== 'over',
    settledSignature,
  })

  const publish = (): void => {
    if (!disposed) deps.onChange(watchRowState({ ...snapshot(), failure }))
  }

  const start = async (hub: string, manual: boolean): Promise<void> => {
    working = true
    failure = null
    publish()
    deps.info(`${manual ? 'manual' : 'automatic'} pairing attempt`)
    let status: PairingStatus
    try {
      status = await deps.run(hub)
    } catch (error: unknown) {
      deps.info(`pairing threw ${error instanceof Error ? error.message : 'unknown error'}`)
      status = { kind: 'failed', reason: 'failed' }
    }
    working = false
    const signature = watchSignature(report)
    // A run that ended neither paired nor failed (idle/working) still cools down, or the next evaluation refires it.
    const next: StoredOutcome =
      status.kind === 'paired'
        ? { kind: 'paired', atMs: deps.now(), keyed: true }
        : { kind: 'failed', reason: status.kind === 'failed' ? status.reason : 'failed', atMs: deps.now(), watchSignature: signature }
    if (status.kind === 'paired') deps.onPaired?.()
    deps.info(`pairing outcome ${status.kind === 'failed' ? `failed ${status.reason}` : status.kind}`)
    if (!disposed && inputs.hub === hub) {
      outcome = next
      failure = next.kind === 'failed' ? next.reason : null
      pairedThisRun = next.kind === 'paired'
      settledSignature = null
      deps.saveOutcome(hub, next)
    }
    publish()
    evaluate()
  }

  const evaluate = (manual = false): void => {
    if (disposed || inputs.hub === null || loadedFor !== inputs.hub) return publish()
    const decision = decideAutoPair(snapshot(), manual)
    // A hold is silent otherwise: say why once per change, so "nothing happened" is explained in the log.
    const why = decision.pair ? null : decision.why
    if (why !== lastHold) {
      lastHold = why
      if (why !== null) deps.info(`holding ${why}`)
    }
    publish()
    if (decision.pair) void start(inputs.hub, manual)
  }

  const setLink = (next: WatchLink): void => {
    link = next
    if (grace === 'idle' && report === null && link.activated && link.installed) {
      grace = 'running'
      cancelGrace = deps.startTimer(() => {
        cancelGrace = null
        grace = 'over'
        evaluate()
      }, REPORT_GRACE_MS)
    }
    evaluate()
  }

  return {
    setInputs(next) {
      const hubChanged = next.hub !== inputs.hub
      inputs = next
      if (hubChanged) {
        outcome = null
        failure = null
        pairedThisRun = false
        settledSignature = null
        loadedFor = null
        const hub = next.hub
        if (hub !== null) {
          void deps.loadOutcome(hub).then((stored) => {
            if (disposed || inputs.hub !== hub) return
            outcome = stored
            loadedFor = hub
            evaluate()
          })
        }
      }
      evaluate()
    },
    setLink,
    receive(body) {
      const nextLink = parseWatchLink(body)
      if (nextLink !== null) return setLink(nextLink)
      const nextReport = parsePairingReport(body)
      if (nextReport === null) return
      report = nextReport
      cancelGrace?.()
      cancelGrace = null
      grace = 'over'
      if (pairedThisRun && settledSignature === null) settledSignature = watchSignature(nextReport)
      evaluate()
    },
    foreground: () => evaluate(),
    pairAgain: () => evaluate(true),
    dispose() {
      disposed = true
      cancelGrace?.()
      cancelGrace = null
    },
  }
}
