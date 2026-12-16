/**
 * tile-spans — the sizes a Custom wall's tile can take, and how a drag snaps to
 * one (planning#1258).
 *
 * THIS FILE EXISTS TWICE: here (the wall the operator watches) and in
 * `src/grid/wall-spans.ts` (the host that stores and edits them). The embed is
 * a separate bundle that cannot import from the host, so `snapSpan` and
 * `nextSpan` are mirrored; `src/grid/__tests__/wall-spans-single-authority.spec.ts`
 * runs both over the same inputs and fails when they drift.
 */
import type { CellSpan } from './grid-layout'

/** The widest / tallest a tile can be, in cells. */
export const SPAN_MAX = 2

const PRESETS: readonly CellSpan[] = [
  { cw: 1, ch: 1 },
  { cw: 2, ch: 1 },
  { cw: 1, ch: 2 },
  { cw: 2, ch: 2 },
]

function clampCells(cells: number): number {
  return Math.round(cells) >= SPAN_MAX ? 2 : 1
}

/** The next size in the cycle 1×1 → 2×1 → 1×2 → 2×2 → 1×1. */
export function nextSpan(span: CellSpan): CellSpan {
  const at = PRESETS.findIndex((p) => p.cw === span.cw && p.ch === span.ch)
  return PRESETS[(at + 1) % PRESETS.length] ?? { cw: 1, ch: 1 }
}

/** The span a corner drag lands on: the span at pointer-down plus the drag in
 *  TRACKS, each axis snapped to the nearest whole cell between 1 and 2. */
export function snapSpan(start: CellSpan, dx: number, dy: number, trackW: number, trackH: number): CellSpan {
  const w = trackW > 0 ? start.cw + dx / trackW : start.cw
  const h = trackH > 0 ? start.ch + dy / trackH : start.ch
  return { cw: clampCells(w), ch: clampCells(h) }
}

/** "2×1". */
export function spanLabel(span: CellSpan): string {
  return `${String(span.cw)}×${String(span.ch)}`
}
