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
  readonly hubBases: readonly string[]
}

export interface WatchPairerDeps {
  /** One pairing, start to end (`runWatchPairing` wired to the live connection). Always resolves. */
  readonly run: () => Promise<PairingStatus>
  readonly loadOutcome: (hub: string) => Promise<StoredOutcome | null>
  readonly saveOutcome: (hub: string, outcome: StoredOutcome) => void
  readonly now: () => number
  /** One line per attempt and outcome; never the grant. */
  readonly info: (message: string) => void
  readonly onChange: (row: WatchRowState) => void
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
  let inputs: WatchPairerInputs = { hub: null, connected: false, hubBases: [] }
  let link: WatchLink = NO_LINK
  let report: WatchPairingReport | null = null
  let outcome: StoredOutcome | null = null
  // The outcome of `hub` has been read; until then nothing is decided (a stored success must not be missed).
  let loadedFor: string | null = null
  let working = false
  let failure: PairingFailure | null = null
  let disposed = false

  const snapshot = (): AutoPairInput => ({
    nowMs: deps.now(),
    connected: inputs.connected && inputs.hub !== null,
    link,
    report,
    hubBases: inputs.hubBases,
    outcome,
    working,
  })

  const publish = (): void => {
    if (!disposed) deps.onChange(watchRowState({ ...snapshot(), failure }))
  }

  const start = async (hub: string, manual: boolean): Promise<void> => {
    working = true
    failure = null
    publish()
    deps.info(`${manual ? 'manual' : 'automatic'} pairing attempt`)
    const status = await deps.run()
    working = false
    const signature = watchSignature(report)
    const next: StoredOutcome | null =
      status.kind === 'paired'
        ? { kind: 'paired', atMs: deps.now() }
        : status.kind === 'failed'
          ? { kind: 'failed', reason: status.reason, atMs: deps.now(), watchSignature: signature }
          : null
    deps.info(`pairing outcome ${status.kind === 'failed' ? `failed ${status.reason}` : status.kind}`)
    if (next !== null && !disposed && inputs.hub === hub) {
      outcome = next
      failure = next.kind === 'failed' ? next.reason : null
      deps.saveOutcome(hub, next)
    }
    publish()
    evaluate()
  }

  const evaluate = (manual = false): void => {
    if (disposed || inputs.hub === null || loadedFor !== inputs.hub) return publish()
    const decision = decideAutoPair(snapshot(), manual)
    publish()
    if (decision.pair) void start(inputs.hub, manual)
  }

  const setLink = (next: WatchLink): void => {
    link = next
    evaluate()
  }

  return {
    setInputs(next) {
      const hubChanged = next.hub !== inputs.hub
      inputs = next
      if (hubChanged) {
        outcome = null
        failure = null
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
      evaluate()
    },
    foreground: () => evaluate(),
    pairAgain: () => evaluate(true),
    dispose() {
      disposed = true
    },
  }
}
