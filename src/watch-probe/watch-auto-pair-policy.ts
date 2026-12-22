/**
 * When the phone pairs the Apple Watch by itself (planning#1242). Pure: what the watch said, what this install recorded
 * and the clock go in, a verdict comes out; nothing here touches the native module, storage or the network.
 *
 * The watch reports whether it holds a hub credential and to which hub address (never a token). The phone pairs when
 * everything it needs is in place and the watch is unpaired or paired elsewhere. A watch that has not reported yet is
 * unknown: that is treated as unpaired only while this install has no successful pairing recorded for the hub.
 */
import type { PairingFailure } from './watch-pairing.js'

/** A failed attempt is not repeated before this has passed. */
export const RETRY_AFTER_FAILURE_MS = 10 * 60_000

/** A watch that just paired may still be reported as unpaired by an older message on its way. */
export const JUST_PAIRED_MS = 2 * 60_000

/** After the link is up, how long the watch gets to report its pairing before it is treated as unknown-and-unpaired. */
export const REPORT_GRACE_MS = 5_000

/** Failures that cannot mend by waiting: they stop the retries until what the watch reports (or the hub) changes. */
const STOPPING_FAILURES: ReadonlySet<PairingFailure> = new Set(['too-many', 'not-registered', 'not-a-session'])

/** What the watch said about its own pairing. */
export interface WatchPairingReport {
  readonly paired: boolean
  /** The hub address the watch's ACTIVE credential belongs to; null when unpaired. */
  readonly hubBase: string | null
  /** Every hub address the watch holds a credential for (it keeps several, one active); empty when unpaired. */
  readonly hubBases: readonly string[]
  /** The held addresses whose record does not know this phone's id for the hub; absent from an older watch build. */
  readonly unkeyedHubBases: readonly string[]
}

/** What the phone can see of the watch link. */
export interface WatchLink {
  /** The WatchConnectivity session finished activating. */
  readonly activated: boolean
  /** The watch app is installed on the paired watch. */
  readonly installed: boolean
}

export type StoredOutcome =
  /** `keyed`: made by a phone that hands the hub's id over, so a watch still reporting no key cannot be helped by more. */
  | { readonly kind: 'paired'; readonly atMs: number; readonly keyed?: true }
  | { readonly kind: 'failed'; readonly reason: PairingFailure; readonly atMs: number; readonly watchSignature: string }

const FAILURES: readonly PairingFailure[] = [
  'no-hub',
  'not-registered',
  'not-a-session',
  'too-many',
  'no-watch',
  'undelivered',
  'invalid',
  'expired',
  'unreachable',
  'failed',
]

function isFailure(value: unknown): value is PairingFailure {
  return FAILURES.some((failure) => failure === value)
}

/** The last outcome from stored JSON; anything unreadable is none. */
export function parseStoredOutcome(raw: string | null): StoredOutcome | null {
  if (raw === null) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return null
    const kind: unknown = Reflect.get(parsed, 'kind')
    const atMs: unknown = Reflect.get(parsed, 'atMs')
    if (typeof atMs !== 'number' || !Number.isFinite(atMs)) return null
    if (kind === 'paired') return Reflect.get(parsed, 'keyed') === true ? { kind, atMs, keyed: true } : { kind, atMs }
    const reason: unknown = Reflect.get(parsed, 'reason')
    const watchSignature: unknown = Reflect.get(parsed, 'watchSignature')
    if (kind === 'failed' && isFailure(reason) && typeof watchSignature === 'string') {
      return { kind, reason, atMs, watchSignature }
    }
    return null
  } catch {
    return null
  }
}

/** Reads what crossed WatchConnectivity as untrusted input: the watch's pairing report, or null. */
export function parsePairingReport(body: unknown): WatchPairingReport | null {
  if (typeof body !== 'object' || body === null) return null
  if (Reflect.get(body, 'kind') !== 'watch-pair-state') return null
  const paired: unknown = Reflect.get(body, 'paired')
  if (typeof paired !== 'boolean') return null
  const hubBase: unknown = Reflect.get(body, 'hubBase')
  const active = paired && typeof hubBase === 'string' && hubBase !== '' ? hubBase : null
  const listed: unknown = Reflect.get(body, 'hubBases')
  const all = Array.isArray(listed) ? listed.filter((base): base is string => typeof base === 'string' && base !== '') : []
  const unkeyed: unknown = Reflect.get(body, 'unkeyedHubBases')
  const unkeyedBases = Array.isArray(unkeyed) ? unkeyed.filter((base): base is string => typeof base === 'string' && base !== '') : []
  return {
    paired,
    hubBase: active,
    hubBases: paired ? (all.length > 0 ? all : active === null ? [] : [active]) : [],
    unkeyedHubBases: paired ? unkeyedBases : [],
  }
}

/** The link facts of a `watch-state` message. A native build older than `activated` is read as activated. */
export function parseWatchLink(body: unknown): WatchLink | null {
  if (typeof body !== 'object' || body === null) return null
  if (Reflect.get(body, 'kind') !== 'watch-state') return null
  return { activated: Reflect.get(body, 'activated') !== false, installed: Reflect.get(body, 'installed') === true }
}

/** `scheme://host[:port]` of an address, or null when it is not one. */
export function originOf(address: string | null): string | null {
  if (address === null) return null
  try {
    return new URL(address).origin
  } catch {
    return null
  }
}

/** One word for where the watch stands, to tell "the state changed" from "the same state again". */
export function watchSignature(report: WatchPairingReport | null): string {
  if (report === null) return 'unknown'
  if (!report.paired) return 'unpaired'
  const origins = report.hubBases.map((base) => originOf(base) ?? '').sort()
  const unkeyed = report.unkeyedHubBases.map((base) => originOf(base) ?? '').sort()
  return `paired:${originOf(report.hubBase) ?? ''}:${origins.join(',')}:${unkeyed.join(',')}`
}

/** True when the watch holds a credential for one of this hub's addresses, active or not: pairing is per hub. */
export function isPairedToHub(report: WatchPairingReport | null, hubBases: readonly string[]): boolean {
  if (report === null || !report.paired) return false
  return report.hubBases.some((held) => {
    const origin = originOf(held)
    return origin !== null && hubBases.includes(origin)
  })
}

/** True when the watch holds this hub but does not know the phone's id for it (a record migrated from the single-hub watch). */
export function heldWithoutKey(report: WatchPairingReport | null, hubBases: readonly string[]): boolean {
  if (report === null || !report.paired) return false
  return report.unkeyedHubBases.some((held) => {
    const origin = originOf(held)
    return origin !== null && hubBases.includes(origin)
  })
}

export interface AutoPairInput {
  /** Connected to the hub, with a signed-in session to mint the grant. */
  readonly connected: boolean
  readonly link: WatchLink
  readonly report: WatchPairingReport | null
  /** The origins this hub is reached at (`hubAddresses`). */
  readonly hubBases: readonly string[]
  readonly outcome: StoredOutcome | null
  readonly working: boolean
  readonly nowMs: number
  /** The watch has not reported yet and the grace for its first report has not run out: it is unknown, not unpaired. */
  readonly awaitingReport: boolean
  /** `watchSignature` of the first report after this run's own successful pairing; null before one. */
  readonly settledSignature: string | null
}

export type WaitingFor = 'hub' | 'session' | 'watch-app' | 'busy' | 'awaiting-report'
export type Holding = 'paired' | 'just-paired' | 'cooling-down' | 'stopped'

export type AutoPairDecision =
  | { readonly pair: true }
  | { readonly pair: false; readonly why: WaitingFor | Holding }

/**
 * Should the phone pair the watch now? `manual` is the person pressing "Pair again": the preconditions still hold, but
 * the watch's reported state, the cool-down and a stopping failure are what they are asking to override.
 */
export function decideAutoPair(input: AutoPairInput, manual = false): AutoPairDecision {
  if (!input.connected) return { pair: false, why: 'hub' }
  if (!input.link.activated) return { pair: false, why: 'session' }
  if (!input.link.installed) return { pair: false, why: 'watch-app' }
  if (input.working) return { pair: false, why: 'busy' }
  if (manual) return { pair: true }

  // A hub the watch holds without the phone's id is paired once more (never changing which hub is active), once per
  // install: a pairing this phone made with the id handed over is not repeated if the watch still reports no key.
  const needsKey = heldWithoutKey(input.report, input.hubBases) && !(input.outcome?.kind === 'paired' && input.outcome.keyed === true)
  if (isPairedToHub(input.report, input.hubBases) && !needsKey) return { pair: false, why: 'paired' }
  if (input.report === null && input.outcome?.kind === 'paired') return { pair: false, why: 'paired' }

  if (input.report === null && input.awaitingReport) return { pair: false, why: 'awaiting-report' }

  const { outcome, nowMs } = input
  // The watch was paired in this run and has said where it stands since: the same word again is not news, whatever
  // address it names (re-pairing would only mint another credential).
  if (outcome?.kind === 'paired' && input.settledSignature === watchSignature(input.report)) {
    return { pair: false, why: 'paired' }
  }
  if (outcome?.kind === 'paired' && nowMs - outcome.atMs < JUST_PAIRED_MS) return { pair: false, why: 'just-paired' }
  if (outcome?.kind === 'failed') {
    if (STOPPING_FAILURES.has(outcome.reason) && outcome.watchSignature === watchSignature(input.report)) {
      return { pair: false, why: 'stopped' }
    }
    if (nowMs - outcome.atMs < RETRY_AFTER_FAILURE_MS) return { pair: false, why: 'cooling-down' }
  }
  return { pair: true }
}

export type WatchRowState =
  | { readonly kind: 'hidden' }
  | { readonly kind: 'waiting' }
  | { readonly kind: 'working' }
  | { readonly kind: 'paired' }
  | { readonly kind: 'failed'; readonly reason: PairingFailure }

/** What the settings row says. `failure` is the attempt in this run, else the stored one. */
export function watchRowState(input: AutoPairInput & { readonly failure: PairingFailure | null }): WatchRowState {
  if (!input.link.installed) return { kind: 'hidden' }
  if (input.working) return { kind: 'working' }
  if (isPairedToHub(input.report, input.hubBases)) return { kind: 'paired' }
  if (input.report === null && input.outcome?.kind === 'paired') return { kind: 'paired' }
  // The watch's own report of the pairing it just made may still be on its way.
  if (input.outcome?.kind === 'paired' && input.nowMs - input.outcome.atMs < JUST_PAIRED_MS) return { kind: 'paired' }
  const reason = input.failure ?? (input.outcome?.kind === 'failed' ? input.outcome.reason : null)
  if (reason !== null) return { kind: 'failed', reason }
  return { kind: 'waiting' }
}
