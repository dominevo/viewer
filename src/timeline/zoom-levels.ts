/** The time ranges a vertical timeline can show, and the row they are drawn on. Pure: no React, no i18n. */

const MINUTES_PER_HOUR = 60

/**
 * Vertical-list zoom levels, WIDEST RANGE → NARROWEST (minutes covered by one
 * row, and the wall-clock stretch that fills one span).
 *
 * The operator picks a RANGE, not a density: the footer offers 15m · 30m · 1h ·
 * 3h · 6h · 12h and the row granularity comes along with it. That replaced a
 * (−)/(+) pair that stepped an unnamed "level" — two controls for one setting,
 * whose current value could only be inferred from how tall the rows looked.
 *
 * The index ordering is unchanged (higher index = finer scale), because every
 * geometry helper in `timeline-geometry.ts` and every scroll mapping is written
 * against it. The SELECTOR lists them shortest-range-first via
 * {@link zoomIndicesByRange} — the ladder's internal order is not an operator
 * fact. Auto zoom's floor is the tightest rung (15m).
 *
 * Default open stays 30m (index 4): the 15m rung is available from the menu and
 * from Auto when the scrub is slow, but opening there is denser than the
 * operator asked to land on.
 */
export interface ZoomLevelSpec {
  /** Minutes covered by a single row at this zoom. */
  readonly rowMinutes: number
  /** Hours covered by one span (newest-first) at this zoom. Sub-hour ranges are
   *  fractional — 0.5 is the 30-minute range, 0.25 is 15 minutes. */
  readonly spanHours: number
  /**
   * Pixels one row is drawn over. The scale is this AND `rowMinutes`; the labels follow `rowMinutes` alone, so a level
   * is opened up here: half-minute rows would print each HH:MM twice (planning#1722).
   */
  readonly rowHeightPx: number
}

/** Fixed pixel height of one vertical timeline row, on every level but the closest. */
export const TIMELINE_ROW_HEIGHT = 34

export const ZOOM_LEVELS: readonly ZoomLevelSpec[] = [
  { rowMinutes: 30, spanHours: 12, rowHeightPx: TIMELINE_ROW_HEIGHT }, // 0 — widest range
  { rowMinutes: 15, spanHours: 6, rowHeightPx: TIMELINE_ROW_HEIGHT },
  { rowMinutes: 5, spanHours: 3, rowHeightPx: TIMELINE_ROW_HEIGHT },
  { rowMinutes: 2, spanHours: 1, rowHeightPx: TIMELINE_ROW_HEIGHT },
  { rowMinutes: 1, spanHours: 0.5, rowHeightPx: TIMELINE_ROW_HEIGHT }, // 4 — default open (30m)
  { rowMinutes: 1, spanHours: 0.25, rowHeightPx: 2 * TIMELINE_ROW_HEIGHT }, // 5 — tightest (15m); Auto floor
]

/**
 * Default zoom index — the **30m** range (1-minute rows).
 *
 * Was 3 (1h) and before that 2 (3h / legacy 5-minute rows). Opening on a wider
 * span buries the thing that just happened; half an hour is what the operator
 * asked to land on. The 15m rung is index 5 — Auto may reach it; the default
 * open does not.
 */
export const DEFAULT_ZOOM_INDEX = 4

/** Clamp an arbitrary integer into a valid zoom index. */
export function clampZoomIndex(index: number): number {
  if (index < 0) return 0
  if (index > ZOOM_LEVELS.length - 1) return ZOOM_LEVELS.length - 1
  return Math.floor(index)
}

/** A zoom level's RANGE as the control says it: a number and its unit. Kept
 *  structured rather than a formatted string so the "30m"/"12h" rendering stays
 *  in i18n and this module stays pure. */
export interface ZoomSpanLabel {
  readonly value: number
  readonly unit: 'minutes' | 'hours'
}

/**
 * The range a zoom level shows, as the button reports it.
 *
 * The active value must be legible WITHOUT opening the selector — that is the
 * whole reason the two stepper buttons became one. Sub-hour ranges read in
 * minutes so the ladder is `15m · 30m · 1h · 3h · 6h · 12h` rather than
 * `0.25h` / `0.5h`.
 */
export function zoomSpanLabel(zoomIndex: number): ZoomSpanLabel {
  const { spanHours } = ZOOM_LEVELS[clampZoomIndex(zoomIndex)]
  return spanHours < 1
    ? { value: Math.round(spanHours * MINUTES_PER_HOUR), unit: 'minutes' }
    : { value: spanHours, unit: 'hours' }
}

/**
 * Zoom indices ordered by RANGE, shortest → longest — the order the selector
 * lists them in.
 *
 * Derived by sorting on `spanHours` rather than by reversing the array: the
 * ladder's coarsest-first order is an implementation detail of the geometry
 * helpers, and a selector that silently inherits it would flip the moment a
 * level is inserted out of order.
 */
export function zoomIndicesByRange(): readonly number[] {
  return ZOOM_LEVELS.map((_, index) => index).sort(
    (a, b) => ZOOM_LEVELS[a].spanHours - ZOOM_LEVELS[b].spanHours,
  )
}
