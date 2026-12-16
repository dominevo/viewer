/**
 * receiver-diagnostics — what an `auto` session's RECEIVER saw, for the log.
 *
 * A black picture behind a PLI storm is invisible from the hub: it logs what it
 * sent, never what arrived. This reads the PeerConnection's own statistics and
 * writes a line only when something happened — a change of the served profile,
 * or a distress sample (no frames decoded while connected, a freeze, a PLI
 * burst, dropped frames). A calm session logs nothing, and distress is
 * rate-limited so a stalled tile cannot flood the log.
 *
 * It decides nothing: no tier is chosen here (the hub's ladder owns that).
 */

export type ServedProfile = 'high' | 'mid' | 'low'

/** One read of the receiver. Counters are cumulative; `null` = the browser has none (never zero). */
export interface ReceiverStats {
  readonly framesDecoded: number | null
  readonly framesDropped: number | null
  readonly freezeCount: number | null
  readonly pliCount: number | null
  /** `availableIncomingBitrate` of the nominated pair, kbps, where the browser reports it. */
  readonly availableKbps: number | null
}

export type DistressKind = 'zero-decode' | 'freeze' | 'pli-burst' | 'frames-dropped'

/** Key-frame requests in one sample that count as a burst. */
export const PLI_BURST = 3
/** Share of decoded+dropped frames that are dropped, in one sample, that counts as distress. */
export const DROPPED_FRAME_RATIO = 0.1
/** At most one distress line per this long. */
export const DISTRESS_LOG_MIN_INTERVAL_MS = 10_000
/** How often the receiver is read. */
export const RECEIVER_POLL_MS = 2000

function delta(now: number | null, before: number | null): number | null {
  return now === null || before === null || now < before ? null : now - before
}

/**
 * What is wrong between two reads of the SAME connection, or null. `connected`
 * is the caller's word that the tile is meant to be playing (not paused, not
 * connecting): without it a zero decode is just a tile that is not running.
 */
export function classifyDistress(
  prev: ReceiverStats | null,
  cur: ReceiverStats,
  connected: boolean,
): DistressKind | null {
  if (prev === null) return null
  const decoded = delta(cur.framesDecoded, prev.framesDecoded)
  if (connected && decoded === 0) return 'zero-decode'
  const freezes = delta(cur.freezeCount, prev.freezeCount)
  if (freezes !== null && freezes > 0) return 'freeze'
  const plis = delta(cur.pliCount, prev.pliCount)
  if (plis !== null && plis >= PLI_BURST) return 'pli-burst'
  const dropped = delta(cur.framesDropped, prev.framesDropped)
  if (dropped !== null && decoded !== null && dropped + decoded > 0) {
    if (dropped / (dropped + decoded) > DROPPED_FRAME_RATIO) return 'frames-dropped'
  }
  return null
}

export interface DiagnosticsState {
  readonly prev: ReceiverStats | null
  readonly epoch: number
  readonly profile: ServedProfile | null
  readonly lastDistressLogMs: number | null
}

export const INITIAL_DIAGNOSTICS: DiagnosticsState = {
  prev: null,
  epoch: 0,
  profile: null,
  lastDistressLogMs: null,
}

export interface DiagnosticLine {
  readonly msg: 'served profile changed' | 'receiver distress'
  readonly data: Readonly<Record<string, unknown>>
}

export interface DiagnosticsInput {
  readonly atMs: number
  /** Bumps whenever the PeerConnection is replaced: its counters restart. */
  readonly epoch: number
  readonly stats: ReceiverStats
  readonly servedProfile: ServedProfile | null
  readonly connected: boolean
}

function statsFields(prev: ReceiverStats | null, cur: ReceiverStats): Record<string, unknown> {
  return {
    framesDecodedDelta: prev === null ? null : delta(cur.framesDecoded, prev.framesDecoded),
    framesDropped: cur.framesDropped,
    freezeCount: cur.freezeCount,
    pliCount: cur.pliCount,
    availableIncomingBitrateKbps: cur.availableKbps,
  }
}

/** One tick: the new state and the lines (zero, one or two) worth writing. */
export function stepDiagnostics(
  state: DiagnosticsState,
  input: DiagnosticsInput,
): { readonly state: DiagnosticsState; readonly lines: readonly DiagnosticLine[] } {
  const sameConnection = state.prev !== null && state.epoch === input.epoch
  const prev = sameConnection ? state.prev : null
  const lines: DiagnosticLine[] = []
  let lastDistressLogMs = state.lastDistressLogMs
  let profile = state.profile

  if (input.servedProfile !== null) {
    if (profile !== null && profile !== input.servedProfile) {
      lines.push({
        msg: 'served profile changed',
        data: { from: profile, to: input.servedProfile, ...statsFields(prev, input.stats) },
      })
    }
    profile = input.servedProfile
  }

  const distress = classifyDistress(prev, input.stats, input.connected)
  if (
    distress !== null &&
    (lastDistressLogMs === null || input.atMs - lastDistressLogMs >= DISTRESS_LOG_MIN_INTERVAL_MS)
  ) {
    lastDistressLogMs = input.atMs
    lines.push({
      msg: 'receiver distress',
      data: { kind: distress, servedProfile: input.servedProfile, ...statsFields(prev, input.stats) },
    })
  }

  return {
    state: { prev: input.stats, epoch: input.epoch, profile, lastDistressLogMs },
    lines,
  }
}

export interface DiagnosticsLoopDeps {
  readonly intervalMs: number
  readonly now: () => number
  readonly setInterval: (fn: () => void, ms: number) => unknown
  readonly clearInterval: (handle: unknown) => void
  /** The PeerConnection read; `null` when there is no connection yet. */
  readonly read: () => Promise<{ readonly epoch: number; readonly stats: ReceiverStats } | null>
  readonly servedProfile: () => ServedProfile | null
  readonly connected: () => boolean
  readonly emit: (line: DiagnosticLine) => void
  /** A failed read, said at debug level (never swallowed). */
  readonly onReadError: (error: unknown) => void
}

/**
 * Start polling; the returned function stops it. A read still in flight when it
 * is called is dropped on arrival — nothing is emitted after `stop`.
 */
export function startReceiverDiagnostics(deps: DiagnosticsLoopDeps): () => void {
  let cancelled = false
  let state = INITIAL_DIAGNOSTICS
  const handle = deps.setInterval(() => {
    void deps
      .read()
      .then((reading) => {
        if (cancelled || reading === null) return
        const step = stepDiagnostics(state, {
          atMs: deps.now(),
          epoch: reading.epoch,
          stats: reading.stats,
          servedProfile: deps.servedProfile(),
          connected: deps.connected(),
        })
        state = step.state
        for (const line of step.lines) deps.emit(line)
      })
      .catch((error: unknown) => {
        if (!cancelled) deps.onReadError(error)
      })
  }, deps.intervalMs)
  return () => {
    cancelled = true
    deps.clearInterval(handle)
  }
}
