/**
 * audio-range — the stored audio level around a recorded playback time
 * (planning#1767).
 *
 * The meter must not flicker as the playhead moves, so the level is not part of
 * the overlay window: a range of {@link AUDIO_RANGE_HALF_MS} each side is read,
 * held through a scrub, and renewed before its edge. Pure over an injected read.
 *
 * Size of an answer: one raw point per 10 s, so one hour is 360 points, well
 * under the hub's `maxPoints`. A cut answer (`truncated`) keeps the NEWEST
 * points, and the held range claims only those.
 *
 * Unknown is null everywhere, never 0 (D315, D393).
 */

/** The device-history series the hub keeps the audio level in. */
export const AUDIO_LEVEL_HISTORY_KEY = 'addon:pipeline-analytics/audio-level'

export const AUDIO_RANGE_HALF_MS = 30 * 60_000
/** The next range is read once the playhead is this close to an edge. */
export const AUDIO_RANGE_MARGIN_MS = 5 * 60_000
/** The same, for a range that reached past now: this close to its last point. */
export const AUDIO_LIVE_MARGIN_MS = 30_000
/** Such a range is not read again more often than this. */
export const AUDIO_LIVE_REREAD_MS = 15_000
/** A failed read is not asked again before this. */
export const AUDIO_RETRY_MS = 10_000
/** A failed read is asked again by itself this many times, where the playhead stands. */
export const AUDIO_SELF_RETRIES = 3
export const AUDIO_MAX_POINTS = 1_000

/** How far from its point a level still answers: the raw level is stored every
 *  10 s and may miss a few; a rollup bucket reaches its own width. */
export const AUDIO_REACH_BY_RESOLUTION: Readonly<Record<string, number>> = {
  raw: 60_000,
  '5m': 300_000,
  '1h': 3_600_000,
  '1d': 86_400_000,
}
const RAW_REACH_MS = 60_000

export interface AudioPoint {
  readonly t: number
  readonly dbfs: number
}

export interface AudioSeries {
  /** Sorted by time. */
  readonly points: readonly AudioPoint[]
  readonly reachMs: number
}

export interface AudioRange {
  readonly deviceId: number
  readonly from: number
  readonly to: number
  readonly readAt: number
  /** The time the read was centred on. */
  readonly centre: number
  /** Null = the hub answered and holds no point here. */
  readonly series: AudioSeries | null
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** `deviceHistory.query` answer → the series; null when it holds no point. */
export function parseAudioSeries(raw: unknown): AudioSeries | null {
  if (!isRecord(raw) || !Array.isArray(raw.series)) return null
  const first = raw.series.find(isRecord)
  if (first === undefined || !Array.isArray(first.points)) return null
  const points: AudioPoint[] = []
  for (const p of first.points) {
    if (!isRecord(p)) continue
    const t = num(p.t)
    const dbfs = num(p.last) ?? num(p.mean)
    if (t === null || dbfs === null) continue
    points.push({ t, dbfs })
  }
  if (points.length === 0) return null
  const reachMs =
    (typeof raw.resolution === 'string' ? AUDIO_REACH_BY_RESOLUTION[raw.resolution] : undefined) ?? RAW_REACH_MS
  return { points: points.sort((a, b) => a.t - b.t), reachMs }
}

/** The level of the nearest point on either side of `t`, within reach. */
export function audioNear(series: AudioSeries | null | undefined, t: number): number | null {
  if (series === null || series === undefined) return null
  const { points } = series
  let lo = 0
  let hi = points.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((points[mid]?.t ?? Infinity) <= t) lo = mid + 1
    else hi = mid
  }
  const before = points[lo - 1]
  const after = points[lo]
  const nearest =
    before === undefined || (after !== undefined && after.t - t < t - before.t) ? after : before
  return nearest !== undefined && Math.abs(nearest.t - t) <= series.reachMs ? nearest.dbfs : null
}

/** What the meter shows at `t` from the held range. */
export function levelAt(range: AudioRange | null, deviceId: number, t: number): number | null {
  return range !== null && range.deviceId === deviceId ? audioNear(range.series, t) : null
}

function needsRead(held: AudioRange | null, deviceId: number, t: number, now: number): boolean {
  if (held === null || held.deviceId !== deviceId) return true
  // Reading around the same place again would answer the same.
  const elsewhere = Math.abs(t - held.centre) > AUDIO_RANGE_MARGIN_MS
  if (t < held.from + AUDIO_RANGE_MARGIN_MS || t > held.to - AUDIO_RANGE_MARGIN_MS) return elsewhere
  if (held.to <= held.readAt || now - held.readAt < AUDIO_LIVE_REREAD_MS) return false
  const points = held.series?.points
  const last = points?.[points.length - 1]?.t ?? held.readAt
  return t > last - AUDIO_LIVE_MARGIN_MS
}

function serves(range: AudioRange | null, deviceId: number, t: number): boolean {
  return range !== null && range.deviceId === deviceId && t >= range.from && t <= range.to
}

export interface AudioRangeReaderOptions {
  /** The hub's `deviceHistory.query` answer; rejects when it did not answer. */
  readonly read: (deviceId: number, from: number, to: number) => Promise<unknown>
  readonly onChange: (range: AudioRange | null) => void
  readonly now: () => number
}

export interface AudioRangeReader {
  /** The playhead is here now. Reads at most one range at a time. */
  readonly want: (deviceId: number, t: number) => void
  /** Nothing is wanted any more: the held range is dropped. */
  readonly reset: () => void
}

export function createAudioRangeReader(options: AudioRangeReaderOptions): AudioRangeReader {
  let held: AudioRange | null = null
  let wanted: { readonly deviceId: number; readonly t: number } | null = null
  let inFlight = false
  let failedAt: number | null = null
  let retries = 0
  let retryTimer: ReturnType<typeof setTimeout> | undefined

  const cancelRetry = (): void => {
    clearTimeout(retryTimer)
    retryTimer = undefined
  }

  // A playhead that stands still asks nothing more, so a failure asks again itself.
  const retryLater = (): void => {
    cancelRetry()
    if (retries >= AUDIO_SELF_RETRIES) return
    retryTimer = setTimeout(() => {
      retries += 1
      failedAt = null
      pump()
    }, AUDIO_RETRY_MS)
  }

  const hold = (next: AudioRange | null): void => {
    if (next === held) return
    held = next
    options.onChange(next)
  }

  const pump = (): void => {
    if (inFlight || wanted === null) return
    const { deviceId, t } = wanted
    const now = options.now()
    if (failedAt !== null && now - failedAt < AUDIO_RETRY_MS) return
    if (!needsRead(held, deviceId, t, now)) return
    const from = t - AUDIO_RANGE_HALF_MS
    const to = t + AUDIO_RANGE_HALF_MS
    cancelRetry()
    inFlight = true
    options
      .read(deviceId, from, to)
      .then((raw) => {
        inFlight = false
        failedAt = null
        retries = 0
        // Another camera (or none) by now: the answer is not wanted.
        if (wanted?.deviceId !== deviceId) return pump()
        const series = parseAudioSeries(raw)
        const cut = isRecord(raw) && raw.truncated === true
        const oldest = cut ? series?.points[0]?.t : undefined
        const next: AudioRange = { deviceId, from: oldest ?? from, to, readAt: now, centre: t, series }
        // A late answer for a place left behind does not take over from a range that still serves.
        if (!serves(held, deviceId, wanted.t) || serves(next, deviceId, wanted.t)) hold(next)
        pump()
      })
      .catch(() => {
        // The held range stays: it still answers where it serves.
        inFlight = false
        // The failure of a camera no longer wanted holds nothing back.
        if (wanted === null) return
        if (wanted.deviceId !== deviceId) return pump()
        failedAt = options.now()
        retryLater()
      })
  }

  return {
    want(deviceId, t) {
      if (held !== null && held.deviceId !== deviceId) hold(null)
      if (wanted !== null && wanted.deviceId !== deviceId) {
        failedAt = null
        cancelRetry()
      }
      if (wanted?.deviceId !== deviceId || wanted.t !== t) retries = 0
      wanted = { deviceId, t }
      pump()
    },
    reset() {
      wanted = null
      failedAt = null
      retries = 0
      cancelRetry()
      hold(null)
    },
  }
}
