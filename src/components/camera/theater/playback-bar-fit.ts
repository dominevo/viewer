/**
 * What the playback bar's ROOM allows — as distinct from what its MODE offers.
 *
 * ## Why this exists
 *
 * `timeline-layout.ts#playbackBarLayout` answers "which controls does this
 * playback mode have a meaning for". That question has nothing to say about
 * width. This module answers the other one: given the width the bar really
 * has, at the size its tokens really draw, how must the row be laid out so
 * that no control paints over another. `styles.row` has no `overflow`, so an
 * overflow does not clip, it OVERLAPS.
 *
 * ## What it got wrong before (2026-10-06)
 *
 * The operator's web panel, timeline on the right, 380pt rail: the record dot
 * sat on top of +10s next to the speed chip, at every width. Two pricing
 * errors, both measured in a browser:
 *
 *  1. The estimate scaled by WIDTH only. The tokens scale by width times the
 *     toolbar DENSITY (`medium`, the default, is ×1.2), so the bar drawn was a
 *     fifth wider than the bar priced.
 *  2. It priced the two side groups as `leading + trailing`. They are
 *     EQUAL-WEIGHT (`styles.side`, `flex: 1`) so the play button stays at the
 *     centre — each gets half of what the centre leaves, so the row needs
 *     `2 × max(leading, trailing)`. The trailing side (record + speed, 94pt)
 *     is the wider one, and its excess spilled leftward over the transport.
 *
 * ## What THAT got wrong (2026-10-07)
 *
 * The fix wrapped a bar that plainly fitted on one row: the operator's 420pt
 * rail at `medium` drew the transport on a row of its own over LIVE and
 * record + speed, with a third of the row empty. Three causes, all of them
 * pricing, measured on the web build:
 *
 *  1. Symmetric centring was the ONLY one-row shape. `2 × max(side)` charged
 *     the narrow LIVE side for the width of record + speed — 442pt asked of a
 *     420pt bar whose controls take 411.
 *  2. The per-control constants were rounded UP by a fifth (the speed chip
 *     priced at 60, drawn at 49) and nothing ever corrected them.
 *  3. The total was `round(units × scale)`, while every token is rounded on
 *     its own — the estimate and the bar disagreed by a few points either way.
 *
 * So a one-row bar now has TWO shapes before it wraps — centred on the bar,
 * then centred in the room the side groups leave — and the variable widths
 * (the LIVE chip, the speed chip) are MEASURED by the bar itself
 * ({@link PlaybackBarMeasured}); the constants are only the first paint's
 * estimate. Everything is priced in points, token by token, rounded the way
 * the tokens round.
 *
 * ## The ladder
 *
 * Two rules come before any rung (planning#1216). The rung is chosen from the
 * WORST case over every mode, never from the mode on screen, so a state change
 * cannot re-fit the bar; and the shape is always `bar` — equal-weight sides —
 * so the play button is the bar's centre in every state. A `between` shape
 * (centred in what the sides leave) is gone: it moved play by the difference
 * of the two sides.
 *
 * In the order the operator ranked the remedies:
 *
 *  1. one row, everything, the empty slots reserved (the play button never
 *     moves as the mode changes), the capture block (record, snapshot,
 *     training) at the end;
 *  2. TWO rows, where the host can grow (`canWrap`): the transport on the
 *     first, centred on the full width; LIVE (and the speed chip) and the
 *     capture block on the second. The richest wrap rungs (planning#1197) add
 *     the quality selector right of the transport (`sides`, priced twice the
 *     wider one so Play stays centred). A host with a fixed chrome height (the
 *     on-demand overlay's `ONDEMAND_CHROME_HEIGHT`) never gets this rung;
 *  3. tighter gaps and no reservations;
 *  4. the capture block folds into ONE capture button that opens the same
 *     actions in a menu (`capture: 'menu'`) — the 240 pt landscape drawer and
 *     any host where the 108 pt block does not fit;
 *  5. speed and quality behind ONE overflow button;
 *  6. then frame-step (the rarest verb, drawn only while paused), then the
 *     ±10s jog (the day tape still scrubs).
 *
 * That is the order of the RUNGS. What a host actually keeps is also bounded
 * by the two sides, each priced at the wider of the leading side (Go-live +
 * the speed chip, the operator-chosen position) and the trailing one (the
 * capture block or button, plus the overflow button where the quality
 * selector lives — armed too, so it stays reachable while a clip is taken).
 * On a host that cannot wrap, the jog and the step therefore go BEFORE the
 * speed chip or the capture does. The fit takes the worst of the idle and the
 * armed side, so it is the same in every state. Without the selector (small
 * density, no wrap, first-paint estimates) the jog is kept down to about 300 pt
 * and the step is shed first; a MEASURED speed chip wider than the estimate
 * moves that edge up. With the selector offered the jog is shed at 390 pt and
 * below. The 240 pt drawer overflows its floor rung at any density, as before.
 * The play button stays centred in every case: the sides are equal-weight.
 */

import { SPACING } from '../../../theme/tokens.js'
import {
  CHIP_HEIGHT,
  PLAY_HIT,
  TRANSPORT_HIT,
  scaleDimension,
  scaleForWidth,
} from './timeline-scale-tokens.js'

/** Gap set for the row: the token gaps, or the next size down. */
export type PlaybackBarGaps = 'normal' | 'tight'

/** Where record + speed live: in the row, or behind one overflow button. */
export type PlaybackBarSecondary = 'inline' | 'overflow'

/**
 * How the capture verbs (record, snapshot, training) are drawn:
 *
 *  - `block` — ONE fixed-width cluster of three segments ({@link CAPTURE_BLOCK_UNITS}),
 *    swapped in place by Discard + Accept while something is running;
 *  - `menu`  — ONE capture button opening the same actions in a menu, for a
 *    host where the block does not fit.
 */
export type PlaybackBarCapture = 'block' | 'menu'

/** Which layout the available WIDTH can carry. */
export interface PlaybackBarFit {
  /**
   * Keep the empty reservations around the play button, so it does not jump
   * as a mode changes under the operator. Four button-widths of courtesy —
   * the first thing to go on a row that is short of room.
   */
  readonly reserveSlots: boolean
  /** There is room for the ±10s jog pair, if the mode offers it. */
  readonly allowJog: boolean
  /** There is room for the frame-step pair, if the mode offers it. */
  readonly allowStep: boolean
  /** Two rows: transport on top, LIVE + secondaries under it. */
  readonly wrap: boolean
  readonly gaps: PlaybackBarGaps
  readonly secondary: PlaybackBarSecondary
  /** How the capture verbs are drawn: the fixed block, or one button + menu. */
  readonly capture: PlaybackBarCapture
  /**
   * WRAPPED rows only (planning#1197): the first row carries the quality
   * selector right of the transport, in a side slot held so the play button
   * stays the bar's centre. False ⟺ the
   * transport is alone on its row and the selector rides the second row.
   */
  readonly sides: boolean
}

/**
 * Widths the bar MEASURED on itself (`onLayout`), in points at the scale it is
 * drawn at. Absent ⟺ not measured yet (the first paint), or the control is not
 * on screen and never was — the estimate stands in. A width that is not a
 * positive finite number is a measurement that failed, never "zero wide".
 */
export interface PlaybackBarMeasured {
  /** The speed chip, with the label it currently shows. */
  readonly rate?: number
  /** The quality chip on the wrapped first row, with the text it shows. */
  readonly quality?: number
}

/** What the HOST can do and what it draws — the furniture the price depends on. */
export interface PlaybackBarHost {
  /** The token scale the bar is drawn at (`useTimelineScale().scale`), density included. */
  readonly scale: number
  /** The host's chrome may grow a second row. False ⟺ fixed-height chrome. */
  readonly canWrap: boolean
  /** The trailing side carries an icon button (record, or the clip loop). */
  readonly trailingIcon: boolean
  /** The surface binds frame-step. */
  readonly canStep: boolean
  /**
   * The only trailing icon is the clip loop switch (a held clip, no record
   * binding): one chip, not the capture block. Absent ⟺ the record control.
   * Never a function of the mode on screen: the rung is the WORST case over
   * every mode, so a state change cannot re-fit the bar (planning#1216).
   */
  readonly loopOnly?: boolean
  /**
   * The quality selector is drawn (bound, and more than one profile). It rides
   * the trailing side before record and speed, on a wrapped first row when the
   * rung has `sides`, and INSIDE the overflow menu on the overflow rungs
   * ({@link playbackBarQualityPlace}). Absent ⟺ none.
   */
  readonly quality?: boolean
  /** What the bar has measured of its own text-sized controls. */
  readonly measured?: PlaybackBarMeasured
}

// ── The component's own dimensions, at scale 1 ────────────────────────────
//
// Measured on the web build (2026-10-07, `medium`, divided by its 1.2 scale).
// The two text-sized chips are only the FIRST paint's estimate: the bar
// measures them and the measurement replaces these. The spec pins the full
// bar's total so a change to either side has to be made on both.

/** `ui.control.transport` — the ±10 s / frame-step hit (bare glyphs in a 44 pt box). */
const BUTTON = TRANSPORT_HIT
/** `ui.control.chip` — the record / loop / overflow chip, 32 drawn (its hit is 44 via slop). */
const CHIP = CHIP_HEIGHT
/** `ui.control.primary` — the play/pause disc. */
const PRIMARY = PLAY_HIT
/** The leading chip: LIVE + padlock at 32 tall. The wider of the two leading chips. */
const LEADING = 70
/** The Go-live chip (arrow + word), which carries the speed chip beside it. */
const GO_LIVE_CHIP = 54
/** The speed chip with a short label ("1×" draws 49). */
const RATE_CHIP = 52
/**
 * The quality chip: two short lines (the choice over the stream served) and a
 * chevron — the first-paint estimate, until the bar measures the chip itself.
 * The text is the widest label either catalogue has ("Medium", "Media",
 * "Bassa": 6 characters of 11 pt bold at ~7 each, letter-spacing included),
 * the rest is the chip's own padding, chevron, gap and border.
 */
const QUALITY_LABEL_WIDEST = 6 * 7
const QUALITY_CHIP = QUALITY_LABEL_WIDEST + 2 * SPACING.sm + 13 + SPACING.xs + 2
/**
 * The two lines' line height, as a multiple of their font size. Set on both
 * lines so the pair is 2 × this × the font and fits the chip's fixed height
 * (`CHIP_HEIGHT`, less its border) at every scale — the spec walks them.
 */
export const QUALITY_LINE_HEIGHT_RATIO = 1.15
/** Accept with its duration: "0:12" draws 62.5; room for a longer one. */
const ACCEPT_CHIP = 72

/**
 * One segment of the capture block, at scale 1. Three of them are the block
 * (108 pt), and Discard (one segment) + Accept (two) are the same 108 pt, so
 * the block is replaced IN PLACE at the same width (planning#1216).
 */
export const CAPTURE_SEGMENT = 36
export const CAPTURE_SEGMENTS = 3
/** The capture block's width at scale 1: a constant, never measured. */
export const CAPTURE_BLOCK_UNITS = CAPTURE_SEGMENT * CAPTURE_SEGMENTS

interface GapSet {
  /** `styles.row` horizontal padding, each side. */
  readonly pad: number
  /** Between the three groups, between the centre's children, inside a side. */
  readonly gap: number
  /** Between the 32 pt chips of the trailing side: 12 tiles their 44 pt hits exactly. */
  readonly chipGap: number
}

const GAP_SETS: Record<PlaybackBarGaps, GapSet> = {
  normal: { pad: SPACING.md, gap: SPACING.sm, chipGap: SPACING.lg },
  tight: { pad: SPACING.sm, gap: SPACING.xs, chipGap: SPACING.sm },
}

/** The gap tokens a tier draws with, at scale 1 — the bar multiplies by `ui.px`. */
export function playbackBarGapSet(gaps: PlaybackBarGaps): GapSet {
  return GAP_SETS[gaps]
}

/** Every dimension the price reads, in points, rounded as the bar rounds it. */
interface BarDims {
  readonly pad: number
  readonly gap: number
  readonly chipGap: number
  readonly button: number
  readonly chip: number
  readonly primary: number
  readonly leading: number
  readonly goLive: number
  readonly rate: number
  readonly accept: number
  readonly segment: number
  readonly quality: number
}

/** A measurement that can be used: a positive finite width. */
function usable(width: number | undefined): width is number {
  return width !== undefined && Number.isFinite(width) && width > 0
}

function barDims(fit: PlaybackBarFit, h: PlaybackBarHost): BarDims {
  const px = (value: number): number => scaleDimension(value, h.scale)
  const g = GAP_SETS[fit.gaps]
  const rate = h.measured?.rate
  const quality = h.measured?.quality
  return {
    pad: px(g.pad),
    gap: px(g.gap),
    chipGap: px(g.chipGap),
    button: px(BUTTON),
    chip: px(CHIP),
    primary: px(PRIMARY),
    leading: px(LEADING),
    goLive: px(GO_LIVE_CHIP),
    // A measured chip never prices BELOW the estimate: the speed chip is drawn
    // in recorded modes only, and the fit must not depend on the mode on screen.
    rate: usable(rate) ? Math.max(rate, px(RATE_CHIP)) : px(RATE_CHIP),
    accept: px(ACCEPT_CHIP),
    segment: px(CAPTURE_SEGMENT),
    quality: usable(quality) ? quality : px(QUALITY_CHIP),
  }
}

/** The centre cluster: five children (four slot Views + the disc), four gaps —
 *  the slot Views are rendered at zero width when empty, so the gaps are paid
 *  either way. */
function centreWidth(slots: number, d: BarDims): number {
  return d.primary + d.button * slots + d.gap * 4
}

/**
 * What the capture verbs draw, in points: the fixed block, the one capture
 * button, or just the loop chip of a held clip. 0 ⟺ the host has none.
 */
function captureWidth(fit: PlaybackBarFit, host: PlaybackBarHost, d: BarDims): number {
  if (!host.trailingIcon) return 0
  // No capture verbs: the loop switch, then the training segment the bar keeps
  // reachable where there is no block to hold it (a constant, held either way).
  if (host.loopOnly === true) return d.chip + d.chipGap + d.segment
  return fit.capture === 'block' ? 3 * d.segment : d.chip
}

/** The overflow button's share of the trailing side (it follows its neighbour by a gap). */
function overflowShare(fit: PlaybackBarFit, d: BarDims, beside: number): number {
  if (fit.secondary !== 'overflow') return 0
  return beside > 0 ? d.chip + d.chipGap : d.chip
}

/** The selector as the first chip of the trailing side, with the gap that follows it. */
function qualityShare(fit: PlaybackBarFit, host: PlaybackBarHost, d: BarDims, beside: number): number {
  if (host.quality !== true || playbackBarQualityPlace(fit) !== 'trailing') return 0
  return beside > 0 ? d.quality + d.chipGap : d.quality
}

/** The trailing side while nothing runs: the selector, the capture verbs, the overflow. */
function idleTrailing(fit: PlaybackBarFit, host: PlaybackBarHost, d: BarDims): number {
  const capture = captureWidth(fit, host, d)
  return qualityShare(fit, host, d, capture) + capture + overflowShare(fit, d, capture)
}

/**
 * The trailing side while a capture or a selection RUNS: Discard + Accept in
 * the capture block's place — the block's own width on every rung. The
 * overflow button stays, and is PRICED, when it holds the quality selector
 * (which must remain reachable while a clip is being taken); what else it
 * holds (speed) is withdrawn while a selection is armed.
 */
function armedTrailing(fit: PlaybackBarFit, host: PlaybackBarHost, d: BarDims): number {
  if (!host.trailingIcon || host.loopOnly === true) return 0
  const pair = CAPTURE_SEGMENTS * d.segment
  const overflow = host.quality === true ? overflowShare(fit, d, pair) : 0
  return qualityShare(fit, host, d, pair) + pair + overflow
}

/** What a wrapped first row's end slot draws, in points; 0 for a rung without sides or a host without a selector. */
function endSlot(fit: PlaybackBarFit, host: PlaybackBarHost, d: BarDims): number {
  if (playbackBarQualityPlace(fit) !== 'row1') return 0
  return host.quality === true ? d.quality : 0
}

/**
 * What the side slots add to a wrapped first row. The bar renders THREE
 * children on it (start slot, transport, end slot), so two gaps are paid; both
 * slots are held at the end slot's width so Play stays the bar's centre. The
 * start slot is empty (the mute lives on the video overlay only) but rendered.
 */
function sidesWidth(d: BarDims, end: number): number {
  return end <= 0 ? 0 : 2 * (end + d.gap)
}

function centreSlots(fit: PlaybackBarFit, host: PlaybackBarHost): number {
  if (fit.reserveSlots) return 4
  return (fit.allowJog ? 2 : 0) + (fit.allowStep && host.canStep ? 2 : 0)
}

/** Where the quality selector lives on a rung. */
export type PlaybackBarQualityPlace = 'row1' | 'trailing' | 'overflow'

/**
 * The ONE answer to "where is the quality selector" for a rung: right of the
 * transport on a wrapped first row that has `sides`, a row of the overflow menu
 * on the overflow rungs, else the first chip of the trailing side.
 */
export function playbackBarQualityPlace(fit: PlaybackBarFit): PlaybackBarQualityPlace {
  if (fit.wrap && fit.sides) return 'row1'
  if (fit.secondary === 'overflow') return 'overflow'
  return 'trailing'
}

/**
 * The leading side: LIVE (the wider chip), or Go-live with the speed chip
 * beside it. Priced at the wider of the two so the answer does not depend on
 * which mode is on screen.
 */
function leadingWidth(fit: PlaybackBarFit, d: BarDims): number {
  if (fit.secondary === 'overflow') return d.leading
  return Math.max(d.leading, d.goLive + d.gap + d.rate)
}

/** One row (or a wrapped pair of rows) holding `centre` and `trailing`. */
function rowWidth(
  fit: PlaybackBarFit,
  d: BarDims,
  centre: number,
  trailing: number,
  end = 0,
): number {
  const rowPad = d.pad * 2
  const leading = leadingWidth(fit, d)
  if (fit.wrap) {
    // Row 1 is the transport alone, or the transport between two side slots
    // held at equal weight (the row pays TWICE the end slot); row 2 is LIVE
    // (and the speed chip) left, the capture verbs right.
    const rowOne = rowPad + centre + sidesWidth(d, end)
    return Math.max(rowOne, rowPad + leading + d.gap * 2 + trailing)
  }
  // Equal-weight sides, each as wide as the wider of the two: the play button
  // is the bar's centre.
  return rowPad + d.gap * 2 + centre + 2 * Math.max(leading, trailing)
}

/**
 * The WIDEST this fit can render — the worst case over every mode and every
 * state the bar can be switched into without a resize, at the host's real
 * token scale, in points: the idle trailing side, or the armed one (Discard +
 * Accept), whichever is wider, beside a transport cluster that is priced the
 * same in every state (the slots are held — planning#1216).
 */
export function estimateWidestBar(fit: PlaybackBarFit, width: number, host?: PlaybackBarHost): number {
  const h = host ?? defaultHost(width)
  const d = barDims(fit, h)
  const end = endSlot(fit, h, d)
  const trailing = Math.max(idleTrailing(fit, h, d), armedTrailing(fit, h, d))
  return rowWidth(fit, d, centreWidth(centreSlots(fit, h), d), trailing, end)
}

const FULL: PlaybackBarFit = {
  reserveSlots: true,
  allowJog: true,
  allowStep: true,
  wrap: false,
  gaps: 'normal',
  secondary: 'inline',
  capture: 'block',
  sides: false,
}

/** Rungs only a host that can grow a second row may use. */
const WRAP_TIERS: readonly PlaybackBarFit[] = [
  // The richest wrap (planning#1197): the quality selector beside the transport…
  { ...FULL, wrap: true, sides: true },
  // …the same row 1 with tighter gaps, then without the frame-step pair (±10 s
  // stays)…
  { ...FULL, wrap: true, sides: true, gaps: 'tight' },
  { ...FULL, wrap: true, sides: true, gaps: 'tight', reserveSlots: false, allowStep: false },
  // …and the two rows with the transport alone, the badge under Play.
  { ...FULL, wrap: true },
  { ...FULL, wrap: true, reserveSlots: false, gaps: 'tight' },
  // The block does not fit the row: ONE capture button and its menu.
  { ...FULL, wrap: true, reserveSlots: false, gaps: 'tight', capture: 'menu' },
]

/** Every host, after (or instead of) the wrap rungs. */
const SINGLE_ROW_TIERS: readonly PlaybackBarFit[] = [
  { ...FULL, reserveSlots: false, gaps: 'tight' },
  { ...FULL, reserveSlots: false, gaps: 'tight', capture: 'menu' },
  { ...FULL, reserveSlots: false, gaps: 'tight', capture: 'menu', secondary: 'overflow' },
  {
    ...FULL,
    reserveSlots: false,
    gaps: 'tight',
    capture: 'menu',
    secondary: 'overflow',
    allowStep: false,
  },
  {
    ...FULL,
    reserveSlots: false,
    gaps: 'tight',
    capture: 'menu',
    secondary: 'overflow',
    allowStep: false,
    allowJog: false,
  },
]

/** The ladder for a host, richest first. Every entry is a complete answer. */
export function playbackBarTiers(canWrap: boolean): readonly PlaybackBarFit[] {
  if (!canWrap) return [FULL, ...SINGLE_ROW_TIERS]
  return [FULL, ...WRAP_TIERS, ...SINGLE_ROW_TIERS]
}

/** The ladder of a fixed-height host — kept as a constant for its readers. */
export const PLAYBACK_BAR_TIERS: readonly PlaybackBarFit[] = playbackBarTiers(false)

/** The tier that fits everywhere: the bottom of the ladder. */
export const NARROWEST_TIER: PlaybackBarFit = SINGLE_ROW_TIERS[SINGLE_ROW_TIERS.length - 1]

/**
 * The narrowest width the ladder has an answer for at the smallest scale, for
 * a host that records: an armed capture (Discard + Accept with its duration)
 * is the floor, and nothing in it can be dropped. Every real host is wider —
 * the landscape drawer bottoms out at 240pt, the overlay's bar at 222pt.
 */
export const NARROWEST_BAR_WIDTH = 190

/** A host about which nothing is known: no wrap, every control, width-only scale. */
function defaultHost(width: number): PlaybackBarHost {
  return { scale: scaleForWidth(width), canWrap: false, trailingIcon: true, canStep: true }
}

/**
 * Whether the bar should take a new measurement of one of its controls: a
 * usable width that differs from the one it holds by at least half a point.
 * Sub-point jitter must not re-render the bar, and a failed measurement must
 * not erase a good one.
 */
export function acceptMeasuredWidth(current: number | undefined, next: number): boolean {
  if (!usable(next)) return false
  return current === undefined || Math.abs(next - current) >= 0.5
}

/**
 * The richest tier that fits `width`.
 *
 * A width that is not a positive finite number is a measurement that FAILED,
 * and the honest render for one is the tier that fits everywhere — never the
 * full bar, which is what treating a missing measurement as "plenty of room"
 * would give.
 */
export function playbackBarFit(width: number, host?: PlaybackBarHost): PlaybackBarFit {
  if (!Number.isFinite(width) || width <= 0) return NARROWEST_TIER
  const h = host ?? defaultHost(width)
  for (const tier of playbackBarTiers(h.canWrap)) {
    if (estimateWidestBar(tier, width, h) <= width) return tier
  }
  return NARROWEST_TIER
}
