/**
 * time-grid-model — the geometry of `TimeGrid`, pure: where a block of minutes sits on an hour scale, and
 * where the first screen of the grid starts scrolled.
 */

export const MINUTES_PER_HOUR = 60
/** The grid opens this many hours above the first thing worth seeing. */
export const LEAD_HOURS = 1

export interface BlockBox {
  /** Offset from the top of the grid, in points. */
  readonly top: number
  readonly height: number
}

/** Where `[startMin, endMin)` sits on a scale of `hourHeight` points per hour. */
export function blockBox(startMin: number, endMin: number, hourHeight: number): BlockBox {
  return { top: (startMin / MINUTES_PER_HOUR) * hourHeight, height: Math.max(0, ((endMin - startMin) / MINUTES_PER_HOUR) * hourHeight) }
}

/** Fraction of the column width a lane takes, and its left offset, for `columns` lanes. */
export function laneBox(column: number, columns: number): { readonly left: number; readonly width: number } {
  const width = 1 / Math.max(1, columns)
  return { left: column * width, width }
}

/**
 * Where the grid is first scrolled: an hour above the earliest block of the visible days, else an hour
 * above `fallbackMin` (the working day start, or now when today is shown). Never above midnight.
 */
export function initialScrollMinutes(blockStarts: readonly number[], fallbackMin: number): number {
  const earliest = blockStarts.length > 0 ? Math.min(...blockStarts) : fallbackMin
  return Math.max(0, Math.floor(earliest / MINUTES_PER_HOUR - LEAD_HOURS) * MINUTES_PER_HOUR)
}
