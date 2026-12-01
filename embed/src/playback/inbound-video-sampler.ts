/**
 * A 1 s getStats probe on the inbound video track while a scrub / recorded
 * session is active (planning#852). It separates "the decoder stopped
 * producing frames" (framesDecoded flat while framesReceived climbs) from
 * "frames are painted but the ack path broke" (framesDecoded climbs, no acks).
 * Instrumentation only: it reads, never writes, and never throws.
 */

/** The slice of an RTCStatsReport the probe reads. */
export interface StatsReportLike {
  forEach(cb: (stat: Record<string, unknown>) => void): void
}

export type StatsProvider = () => Promise<StatsReportLike | null>

export type InboundVideoLog = (msg: string, data: Record<string, unknown>) => void

export const INBOUND_VIDEO_SAMPLE_MS = 1000
export const INBOUND_VIDEO_LOG_MSG = 'scrub:inbound-video'

const NUMERIC_FIELDS = [
  'framesReceived',
  'framesDecoded',
  'keyFramesDecoded',
  'framesDropped',
  'pliCount',
  'frameWidth',
  'frameHeight',
] as const

/** The compact line for one report; null when it carries no inbound video. */
export function inboundVideoLine(report: StatsReportLike): Record<string, unknown> | null {
  let line: Record<string, unknown> | null = null
  report.forEach((stat) => {
    if (line !== null || stat.type !== 'inbound-rtp') return
    if (stat.kind !== 'video' && stat.mediaType !== 'video') return
    const next: Record<string, unknown> = {}
    for (const field of NUMERIC_FIELDS) {
      const value = stat[field]
      if (typeof value === 'number') next[field] = value
    }
    const impl = stat.decoderImplementation
    if (typeof impl === 'string') next.decoderImplementation = impl
    line = next
  })
  return line
}

export interface InboundVideoSamplerDeps {
  readonly getStats: StatsProvider
  readonly log: InboundVideoLog
  readonly intervalMs?: number
}

/** Starts the probe; the returned function stops it (idempotent). */
export function startInboundVideoSampler(deps: InboundVideoSamplerDeps): () => void {
  let stopped = false
  let inFlight = false
  const tick = (): void => {
    if (stopped || inFlight) return
    inFlight = true
    deps
      .getStats()
      .then((report) => {
        if (stopped || report === null) return
        const line = inboundVideoLine(report)
        if (line !== null) deps.log(INBOUND_VIDEO_LOG_MSG, line)
      })
      .catch(() => undefined)
      .finally(() => {
        inFlight = false
      })
  }
  const handle = setInterval(tick, deps.intervalMs ?? INBOUND_VIDEO_SAMPLE_MS)
  return () => {
    if (stopped) return
    stopped = true
    clearInterval(handle)
  }
}
