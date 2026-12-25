/**
 * An answer of the hub as something to draw: a line, bars of what was used, or the states over time, and the one figure that
 * says it. What was not recorded is a hole, never a zero.
 */
import { DAY_MS, type TimeWindow } from './chart-window.js'
import type { HistoryAnswer, HistoryPoint, Resolution, Series } from './series.js'

export interface LinePoint {
  readonly t: number
  /** `null` = the line stops here. */
  readonly v: number | null
}

export interface Bar {
  readonly from: number
  readonly to: number
  /** `null` = not known. */
  readonly v: number | null
}

export interface Segment {
  readonly from: number
  readonly to: number
  readonly state: string
}

const BUCKET_MS = { raw: 10_000, '5m': 300_000, '1h': 3_600_000, '1d': DAY_MS } as const satisfies Record<Resolution, number>
/** Sampling intervals of silence that make a hole rather than a late sample. */
const GAP_INTERVALS = 2.5
/** A held value that stood longer than this share of the window is drawn standing, then moving: not as one long slope. */
const STOOD_SHARE = 1 / 24

export function lineOf(series: Series, answer: HistoryAnswer, { from, to }: TimeWindow): readonly LinePoint[] {
  const own = answer.points.map((p): LinePoint => ({ t: Math.max(from, p.t), v: p.mean }))
  if (!series.held) {
    const gap = BUCKET_MS[answer.resolution] * GAP_INTERVALS
    return own.flatMap((p, i): readonly LinePoint[] => {
      const next = own[i + 1]
      return next !== undefined && next.t - p.t > gap ? [p, { t: p.t + 1, v: null }] : [p]
    })
  }
  const before = answer.before?.value ?? null
  const opened = before === null || (own[0]?.t ?? Number.POSITIVE_INFINITY) <= from ? own : [{ t: from, v: before }, ...own]
  const stood = (to - from) * STOOD_SHARE
  const held = opened.flatMap((p, i): readonly LinePoint[] => {
    const next = opened[i + 1]
    return next !== undefined && next.t - p.t > stood ? [p, { t: next.t - stood / 8, v: p.v }] : [p]
  })
  const last = held[held.length - 1]
  return last !== undefined && last.t < to ? [...held, { t: to, v: last.v }] : held
}

/** What a counter grew by, in equal parts of the window. */
export function barsOf(answer: HistoryAnswer, { from, to }: TimeWindow): readonly Bar[] {
  const days = (to - from) / DAY_MS
  const count = days <= 1.5 ? 24 : days <= 4 ? Math.round(days * 4) : Math.min(31, Math.round(days))
  const width = (to - from) / count
  const sums = new Map<number, number>()
  for (const p of answer.points) {
    const slot = Math.min(count - 1, Math.max(0, Math.floor((p.t - from) / width)))
    if (p.delta !== null) sums.set(slot, (sums.get(slot) ?? 0) + p.delta)
  }
  return Array.from({ length: count }, (_, i) => ({ from: from + i * width, to: from + (i + 1) * width, v: sums.get(i) ?? null }))
}

const onOff = (v: number | null): string | null => (v === null ? null : v >= 0.5 ? 'true' : 'false')

function stateOf(series: Series, p: HistoryPoint): string | null {
  return series.kind === 'boolean' ? onOff(p.last) : p.state
}

/** The time in each state inside a rolled-up part. */
function sharesOf(series: Series, p: HistoryPoint, ms: number): readonly (readonly [string, number])[] {
  if (series.kind === 'boolean' && p.mean !== null) return [['true', p.mean * ms], ['false', (1 - p.mean) * ms]]
  if (series.kind === 'enum' && p.states !== null) return Object.entries(p.states)
  const state = stateOf(series, p)
  return state === null ? [] : [[state, ms]]
}

export interface StateTimes {
  readonly segments: readonly Segment[]
  /** Milliseconds in each state, the longest first. */
  readonly totals: readonly (readonly [string, number])[]
}

function joined(segments: readonly Segment[]): readonly Segment[] {
  return segments.reduce<readonly Segment[]>((out, s) => {
    const last = out[out.length - 1]
    return last !== undefined && last.state === s.state && last.to >= s.from ? [...out.slice(0, -1), { ...last, to: s.to }] : [...out, s]
  }, [])
}

export function statesOf(series: Series, answer: HistoryAnswer, { from, to }: TimeWindow): StateTimes {
  const totals = new Map<string, number>()
  const add = (state: string, ms: number): void => void totals.set(state, (totals.get(state) ?? 0) + ms)
  const segments: Segment[] = []
  if (answer.resolution === 'raw') {
    const before = series.kind === 'boolean' ? onOff(answer.before?.value ?? null) : (answer.before?.state ?? null)
    const changes = [{ t: from, state: before }, ...answer.points.map((p) => ({ t: Math.max(from, p.t), state: stateOf(series, p) }))]
    changes.forEach(({ t, state }, i) => {
      const end = Math.min(to, changes[i + 1]?.t ?? to)
      if (state === null || end <= t) return
      segments.push({ from: t, to: end, state })
      add(state, end - t)
    })
  } else {
    const ms = BUCKET_MS[answer.resolution]
    for (const p of answer.points) {
      const start = Math.max(from, p.t)
      const end = Math.min(to, p.t + ms)
      const shares = sharesOf(series, p, end - start)
      const whole = shares.reduce((sum, [, part]) => sum + part, 0)
      if (end <= start || whole <= 0) continue
      for (const [state, part] of shares) add(state, (part / whole) * (end - start))
      // The part is drawn in the state it was longest in; the totals keep the real times.
      const [longest] = [...shares].sort((a, b) => b[1] - a[1])
      if (longest !== undefined) segments.push({ from: start, to: end, state: longest[0] })
    }
  }
  return { segments: joined(segments), totals: [...totals].sort((a, b) => b[1] - a[1]) }
}

export type Drawing =
  | { readonly kind: 'line'; readonly points: readonly LinePoint[] }
  | { readonly kind: 'bars'; readonly bars: readonly Bar[] }
  | ({ readonly kind: 'states' } & StateTimes)

/** A window runs a step past now (`windowOf`); what stood until now is not drawn, nor counted, as standing after it. */
export function drawingOf(series: Series, answer: HistoryAnswer, window: TimeWindow, now: number): Drawing {
  if (series.kind === 'counter') return { kind: 'bars', bars: barsOf(answer, window) }
  const known = { from: window.from, to: Math.min(window.to, now) }
  if (series.kind === 'gauge') return { kind: 'line', points: lineOf(series, answer, known) }
  return { kind: 'states', ...statesOf(series, answer, known) }
}

export function isEmptyDrawing(drawing: Drawing): boolean {
  if (drawing.kind === 'line') return drawing.points.every((p) => p.v === null)
  return drawing.kind === 'bars' ? drawing.bars.every((b) => b.v === null) : drawing.segments.length === 0
}

/** The value drawn at an instant; `null` where nothing is. */
export function valueAt(drawing: Drawing, at: number): number | string | null {
  if (drawing.kind === 'bars') return drawing.bars.find((b) => at >= b.from && at < b.to)?.v ?? null
  if (drawing.kind === 'states') return drawing.segments.find((s) => at >= s.from && at < s.to)?.state ?? null
  const before = [...drawing.points].reverse().find((p) => p.t <= at)
  return before?.v ?? null
}

/** A line's last value, or what the bars add up to. */
export function figureOf(drawing: Drawing): number | null {
  if (drawing.kind === 'states') return null
  if (drawing.kind === 'line') return drawing.points[drawing.points.length - 1]?.v ?? null
  const known = drawing.bars.flatMap((b) => (b.v === null ? [] : [b.v]))
  return known.length === 0 ? null : known.reduce((sum, v) => sum + v, 0)
}

/** The mean of a line over its time, for the period before; bars and states add up. */
export function meanOf(points: readonly LinePoint[]): number | null {
  let area = 0
  let time = 0
  points.forEach((p, i) => {
    const next = points[i + 1]
    if (next === undefined || p.v === null || next.v === null) return
    area += ((p.v + next.v) / 2) * (next.t - p.t)
    time += next.t - p.t
  })
  return time === 0 ? null : area / time
}
