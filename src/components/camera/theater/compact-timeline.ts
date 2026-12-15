/**
 * compact-timeline — the numbers and the one decision behind the Wall's compact
 * timeline (planning#1260).
 *
 * Compact is the same timeline body (the list that scrolls through time under
 * the playhead) with its chrome folded into ONE bar and its rows made dense.
 * Everything that differs between the two shapes is derived from the single
 * `compact` flag here, so a control cannot be removed in one place and left in
 * another.
 */
import { CONTROL, SPACING } from '../../../theme/tokens.js'

/** The compact control bar's height (pt). */
export const COMPACT_BAR_HEIGHT = 40
/** A control inside it; the hit area is lifted to the 44pt floor with slop. */
export const COMPACT_CONTROL_HEIGHT = CONTROL.sm
/** A list row: kind dot, time, what was seen, camera. */
export const COMPACT_ROW_HEIGHT = 30

/** The controls the compact bar holds, left to right. */
export type CompactBarControl = 'play' | 'live' | 'day' | 'zoom' | 'filters' | 'clips'

export const COMPACT_BAR_CONTROLS: readonly CompactBarControl[] = ['play', 'live', 'day', 'zoom', 'filters', 'clips']

/** What the timeline chrome carries in each shape — one table, read by the view and pinned by a spec. */
export interface TimelineChrome {
  /** The big transport band (play, jog, rate, record, training collect). */
  readonly transportBand: boolean
  /** The single compact bar. */
  readonly compactBar: boolean
  /** The floating tools bar over the list. */
  readonly floatingTools: boolean
  /** The icons over the activity lanes. */
  readonly laneHeader: boolean
}

export function timelineChromeFor(compact: boolean): TimelineChrome {
  return compact
    ? {
        transportBand: false,
        compactBar: true,
        floatingTools: false,
        laneHeader: false,
      }
    : {
        transportBand: true,
        compactBar: false,
        floatingTools: true,
        laneHeader: true,
      }
}

/** Room the list reserves above its first row: the lane header in full, a hairline of air in compact. */
export function compactTopInset(): number {
  return SPACING.xs
}

/** Room below the last row: no floating bar to clear in compact. */
export function compactBottomInset(): number {
  return SPACING.sm
}

/** The card height of a compact row (0 until the width is measured, like `clusterCardHeight`). */
export function compactCardHeight(cardWidth: number): number {
  return cardWidth <= 0 ? 0 : COMPACT_ROW_HEIGHT
}

/** What the compact bar draws at a given width (planning#1260). */
export interface CompactBarLayout {
  /** The day chip carries its caption; false = the calendar glyph alone. */
  readonly dayCaption: boolean
  /** The zoom group carries − / +; false = just the range label (which opens the preset menu). */
  readonly zoomSteppers: boolean
  /** The Clips button carries its word; false = the glyph alone. */
  readonly clipsCaption: boolean
  /** The Clips button is gone from the bar and is a row of the More menu (the same clips-mode toggle). */
  readonly clipsInMore: boolean
}

const BAR_GLYPH = 14
/** Estimated width of one character of the bar's 11pt captions. */
const BAR_CHAR = 5
const BAR_GAP = SPACING.sm
const BAR_PAD = SPACING.md * 2
const BAR_CHIP_PAD = SPACING.md * 2
const BAR_ROUND = COMPACT_CONTROL_HEIGHT
/** The bar always draws: play, LIVE, day, zoom, Filters, Clips, More — seven controls, six gaps plus the spacer's. */
const BAR_GAPS = BAR_GAP * 7
/** Estimates run short of real text metrics; this much is kept free so nothing touches the right edge. */
const BAR_SLACK = SPACING.md

const DAY_CAPTION_CHARS = 5
const ZOOM_LABEL_CHARS = 4
const LIVE_CHARS = 4
const CLIPS_CHARS = 5

function barWidth(layout: CompactBarLayout): number {
  const live = BAR_CHIP_PAD + LIVE_CHARS * BAR_CHAR
  const day = layout.dayCaption ? BAR_CHIP_PAD + BAR_GLYPH * 2 + BAR_GAP * 2 + DAY_CAPTION_CHARS * BAR_CHAR : BAR_ROUND
  const zoomLabel = ZOOM_LABEL_CHARS * BAR_CHAR
  const zoom = layout.zoomSteppers
    ? BAR_CHIP_PAD + BAR_GLYPH * 2 + SPACING.md * 2 + zoomLabel
    : BAR_CHIP_PAD + zoomLabel
  const clips = layout.clipsInMore
    ? 0
    : layout.clipsCaption
      ? BAR_CHIP_PAD + BAR_GLYPH + BAR_GAP + CLIPS_CHARS * BAR_CHAR
      : BAR_ROUND
  return (
    BAR_PAD +
    BAR_ROUND +
    live +
    day +
    zoom +
    BAR_ROUND +
    clips +
    BAR_ROUND +
    (layout.clipsInMore ? BAR_GAPS - BAR_GAP : BAR_GAPS) +
    BAR_SLACK
  )
}

/** From the most to the least dressed: the order the bar degrades in as it narrows. */
const BAR_LAYOUTS: readonly CompactBarLayout[] = [
  { dayCaption: true, zoomSteppers: true, clipsCaption: true, clipsInMore: false },
  { dayCaption: false, zoomSteppers: true, clipsCaption: true, clipsInMore: false },
  { dayCaption: false, zoomSteppers: false, clipsCaption: true, clipsInMore: false },
  { dayCaption: false, zoomSteppers: false, clipsCaption: false, clipsInMore: false },
  { dayCaption: false, zoomSteppers: false, clipsCaption: false, clipsInMore: true },
]

/**
 * The richest layout whose estimated width fits `width`; the barest one when
 * none does (never a wrap, never an overflow past the last step). An unmeasured
 * bar (`undefined`, before the first layout) draws the full one.
 */
export function compactBarLayout(width: number | undefined): CompactBarLayout {
  const first = BAR_LAYOUTS[0]!
  if (width === undefined || !Number.isFinite(width) || width <= 0) return first
  return BAR_LAYOUTS.find((layout) => barWidth(layout) <= width) ?? BAR_LAYOUTS[BAR_LAYOUTS.length - 1]!
}

/** The estimated width a layout needs — exported so a spec can pin the margin at the panel minimum. */
export function compactBarNeededWidth(layout: CompactBarLayout): number {
  return barWidth(layout)
}
