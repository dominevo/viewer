/**
 * wall-spans — the Custom wall's tile sizes, as CELLS of the wall's own grid
 * (planning#1258).
 *
 * A tile on a Custom wall is 1×1, 2×1, 1×2 or 2×2 cells; the others pack around
 * it in the order they were given (the embed does the packing — `packSpans` in
 * `embed/src/embed/grid-layout.ts`). 1×1 is the default and is stored as
 * absence. Spans are kept PER ORIENTATION: a phone upright and on its side are
 * two walls with a different number of columns.
 *
 * This replaces the factor model (`tile-sizes`, snaps of 1× / 1.5× / 2× / 3×
 * of a fitted box), whose cap collapsed to 1× on a phone with a handful of
 * cameras, so nothing could grow.
 *
 * Which LAYOUT an orientation shows (Auto / N columns / Custom) is the device's
 * (`grid-local-store`); the spans themselves are the wall's: part of an own
 * grid's options, or an account setting keyed by the wall for a derived wall
 * (`store/wall-spans-store`).
 *
 * Pure — no I/O. `embed/src/embed/tile-spans.ts` mirrors the snap and the cycle
 * (the embed is a separate bundle); `__tests__/wall-spans-single-authority.spec.ts`
 * runs both over the same inputs.
 */

/** A tile's size in cells. */
export interface TileSpan {
  readonly cw: 1 | 2
  readonly ch: 1 | 2
}

/** Spans by device id (a string: a JSON object's keys always are). 1×1 is absent. */
export type SpanMap = Readonly<Record<string, TileSpan>>

export type Orientation = 'portrait' | 'landscape'
export const ORIENTATIONS: readonly Orientation[] = ['landscape', 'portrait']

/** The stored shape: loosely typed on disk, normalised by {@link resolveSpans}. */
export interface StoredSpans {
  readonly portrait?: Readonly<Record<string, TileSpan>>
  readonly landscape?: Readonly<Record<string, TileSpan>>
}

export const SPAN_DEFAULT: TileSpan = { cw: 1, ch: 1 }

/** The sizes a tile can have, in the order the size button cycles through them. */
export const SPAN_PRESETS: readonly TileSpan[] = [
  { cw: 1, ch: 1 },
  { cw: 2, ch: 1 },
  { cw: 1, ch: 2 },
  { cw: 2, ch: 2 },
]

/** The widest / tallest a tile can be, in cells. */
export const SPAN_MAX = 2

/** The columns of a Custom wall: a phone upright 2, a landscape window 4. */
export const CUSTOM_COLUMNS: Readonly<Record<Orientation, number>> = { portrait: 2, landscape: 4 }

/** The orientation of a box (a square counts as landscape). */
export function orientationOf(width: number, height: number): Orientation {
  return height > width ? 'portrait' : 'landscape'
}

/**
 * The column count of a Custom wall of `count` tiles. Never fewer than two (so a
 * tile can always be made wider than its neighbour, even with two cameras) and
 * never more than the orientation's own, so a small wall is not drawn in tiny
 * cells.
 */
export function customColumns(count: number, orientation: Orientation): number {
  return Math.min(CUSTOM_COLUMNS[orientation], Math.max(2, Math.floor(count)))
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function cell(value: unknown): 1 | 2 | null {
  return value === 1 || value === 2 ? value : null
}

/** One stored span, validated: null for anything that is not 2×1, 1×2 or 2×2. */
export function parseSpan(raw: unknown): TileSpan | null {
  if (!isRecord(raw)) return null
  const cw = cell(raw['cw'])
  const ch = cell(raw['ch'])
  if (cw === null || ch === null) return null
  return cw === 1 && ch === 1 ? null : { cw, ch }
}

/** One orientation's map, validated: only non-default spans survive. */
export function parseSpanMap(raw: unknown): SpanMap {
  if (!isRecord(raw)) return {}
  const out: Record<string, TileSpan> = {}
  for (const [id, value] of Object.entries(raw)) {
    const span = parseSpan(value)
    if (span !== null) out[id] = span
  }
  return out
}

/** The spans a wall stores for one orientation (never throws, never null). */
export function resolveSpans(stored: unknown, orientation: Orientation): SpanMap {
  if (!isRecord(stored)) return {}
  return parseSpanMap(stored[orientation])
}

/** The stored document with ONE orientation replaced. 1×1 entries are dropped;
 *  an empty orientation disappears; nothing left ⇒ `undefined`. */
export function withSpans(stored: unknown, orientation: Orientation, spans: SpanMap): StoredSpans | undefined {
  const next: { portrait?: SpanMap; landscape?: SpanMap } = {}
  for (const o of ORIENTATIONS) {
    const current = o === orientation ? parseSpanMap(spans) : resolveSpans(stored, o)
    if (Object.keys(current).length > 0) next[o] = current
  }
  return Object.keys(next).length > 0 ? next : undefined
}

/** The map with one tile's span replaced (1×1 removes the entry). */
export function setSpan(spans: SpanMap, deviceId: number, span: TileSpan): SpanMap {
  const { [String(deviceId)]: _dropped, ...rest } = spans
  return span.cw === 1 && span.ch === 1 ? rest : { ...rest, [String(deviceId)]: span }
}

/** The spans of the cameras still on the wall (a removed camera takes its size with it). */
export function spansFor(spans: SpanMap, deviceIds: readonly number[]): SpanMap {
  const out: Record<string, TileSpan> = {}
  for (const id of deviceIds) {
    const span = spans[String(id)]
    if (span !== undefined) out[String(id)] = span
  }
  return out
}

/** A tile's span (1×1 when it has none). */
export function spanOf(spans: SpanMap, deviceId: number): TileSpan {
  return spans[String(deviceId)] ?? SPAN_DEFAULT
}

/** "2×1" — the size as the chip and the announcement say it. */
export function spanLabel(span: TileSpan): string {
  return `${String(span.cw)}×${String(span.ch)}`
}

/** The next size in the cycle 1×1 → 2×1 → 1×2 → 2×2 → 1×1. */
export function nextSpan(span: TileSpan): TileSpan {
  const at = SPAN_PRESETS.findIndex((p) => p.cw === span.cw && p.ch === span.ch)
  return SPAN_PRESETS[(at + 1) % SPAN_PRESETS.length] ?? SPAN_DEFAULT
}

function clampCells(cells: number): 1 | 2 {
  return Math.round(cells) >= SPAN_MAX ? 2 : 1
}

/**
 * The span a corner drag lands on: the tile's span at pointer-down plus the drag
 * distance in TRACKS (one track = one cell of the wall), each axis snapped to
 * the nearest whole cell and kept between 1 and 2.
 */
export function snapSpan(start: TileSpan, dx: number, dy: number, trackW: number, trackH: number): TileSpan {
  const w = trackW > 0 ? start.cw + dx / trackW : start.cw
  const h = trackH > 0 ? start.ch + dy / trackH : start.ch
  return { cw: clampCells(w), ch: clampCells(h) }
}

/** Whether two span maps hold the same sizes. */
export function sameSpans(a: SpanMap, b: SpanMap): boolean {
  const ak = Object.keys(a)
  if (ak.length !== Object.keys(b).length) return false
  return ak.every((k) => b[k]?.cw === a[k]?.cw && b[k]?.ch === a[k]?.ch)
}
