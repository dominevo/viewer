import { GLASS_BAR, glassBarSegment, SPACING } from '../../../theme/tokens.js'

/**
 * What the playback bar's ONE row can hold at the width it really has
 * (planning#1296).
 *
 * The bar is always a single row, nothing behind a "more" button:
 *
 *   ( LIVE | speed over quality )   ( -10 step play step +10 )   ( record | v )
 *
 * Its pieces are drawn at fixed points (the `GLASS_BAR` dense 36 pt segments in three 40 pt
 * pills, the 12 pt gutter) and centred by two equal side slots (the transport sits at the row centre) so the
 * row's width is a sum this module can price EXACTLY, with no layout pass and
 * no wrap ladder. The toolbar density setting does not scale this bar: it is
 * the one that has to hold at 375 and 390 pt.
 *
 * When the sum is wider than the room, controls leave in this order, and only
 * the controls the mode offers can leave at all:
 *
 *  1. the +-10 s jog (the day tape still scrubs; while paused the frame steps
 *     stay - they are the verb a paused frame needs);
 *  2. the frame steps (the rarest verb).
 *
 * A held clip is the exception: the pair is then Previous / Next clip, and
 * nothing else can reach those verbs, so it is NEVER dropped. The frame steps
 * leave first instead (`jogIsClip`).
 *
 * LIVE, the speed/quality chip, play and the export button are never dropped;
 * the floor is the narrowest overlay panel (`ONDEMAND_MIN_WIDTH`).
 */

/**
 * The bar's pieces are the standard glass bar (`GLASS_BAR`, planning#1302): three pills 40 tall,
 * a 4 pt pad inside each, DENSE 36 pt segments, a 16 pt hairline between sub-groups. The 44 pt hit
 * comes from slop.
 */
/** The height of each of the three glass groups. */
export const BAR_GROUP_HEIGHT = GLASS_BAR.height
/** The side padding inside a group, per side. */
export const BAR_GROUP_PAD = GLASS_BAR.padX
/** The side buttons of the transport and the export face: the dense 36 pt segment. */
export const BAR_BUTTON = glassBarSegment(GLASS_BAR.height, true)
/** The play / pause disc: a dense segment too, inside the transport pill. */
export const BAR_PLAY = BAR_BUTTON
/** The bar's glyph box inside a 36 pt segment. */
export const BAR_GLYPH = GLASS_BAR.glyph
/** The app gutter on each side of the row: the shell bar's own side padding. */
export const BAR_GUTTER = SPACING.lg
/** Below this width the gutter halves: a 240 pt overlay panel has none to spare. */
export const BAR_NARROW_BELOW = 300
export const BAR_GUTTER_NARROW = SPACING.md
/** The least gap `space-between` may leave between the three groups. */
export const BAR_GROUP_GAP = SPACING.sm

/** The LIVE segment of the left group (word + lock), fixed so it can be priced. */
export const LIVE_SEGMENT = 44
/** The speed-over-quality chip segment of the left group. */
export const CHIP_SEGMENT = 38
/** A hairline between two sub-groups of a pill, with its margins (`GLASS_BAR.divider`). */
export const SEGMENT_DIVIDER = 1 + 2 * GLASS_BAR.divider.marginX

/** The export split button: the Record face, a hairline, the caret. */
export const EXPORT_FACE = LIVE_SEGMENT
export const EXPORT_CARET = CHIP_SEGMENT
/** The armed pair (Discard, then Accept with its figure, two segments wide), in a 1 pt outline. */
export const ARMED_SEGMENT = BAR_BUTTON
export const ARMED_SEGMENTS = 3
const ARMED_OUTLINE = 2

/** What sits at the end of the row. */
export type PlaybackBarTrailing = 'none' | 'split' | 'armed'

/** What the row has something to draw, before the room decides. */
export interface PlaybackBarHost {
  /** The speed / quality chip is drawn (a rate ladder or a quality choice exists). */
  readonly chip: boolean
  /** The mode offers the +-10 s jog (or prev / next clip). */
  readonly jog: boolean
  /** The pair is Previous / Next clip (a clip is held): it is never dropped. */
  readonly jogIsClip?: boolean
  /** The mode offers the frame steps (recorded and paused, the surface can step). */
  readonly step: boolean
  readonly trailing: PlaybackBarTrailing
}

/** Which of the offered controls the room lets the row keep. */
export interface PlaybackBarFit {
  readonly jog: boolean
  readonly step: boolean
}

/** The gutter at a container width. */
export function playbackBarGutter(width: number): number {
  return Number.isFinite(width) && width > 0 && width < BAR_NARROW_BELOW ? BAR_GUTTER_NARROW : BAR_GUTTER
}

/** The width the row has for its three groups: the container minus both gutters. */
export function playbackBarRoom(width: number): number {
  return width - 2 * playbackBarGutter(width)
}

/**
 * The ONE width of each side slot: the left pill (LIVE, hairline, chip) and the right pill (Record,
 * hairline, caret) are the same pill, two segments of the same two sizes, so the two slots are equal
 * by construction whatever either side holds.
 */
export const SIDE_WIDTH = 2 * BAR_GROUP_PAD + LIVE_SEGMENT + SEGMENT_DIVIDER + CHIP_SEGMENT

/** The left glass group: LIVE, and the chip behind a hairline, in one pill. */
export function leftGroupWidth(chip: boolean): number {
  return 2 * BAR_GROUP_PAD + (chip ? LIVE_SEGMENT + SEGMENT_DIVIDER + CHIP_SEGMENT : LIVE_SEGMENT)
}

/** The transport: ONE pill holding play, the frame steps either side and the jog outside them. */
export function transportWidth(fit: PlaybackBarFit): number {
  const segments = 1 + (fit.step ? 2 : 0) + (fit.jog ? 2 : 0)
  return 2 * BAR_GROUP_PAD + segments * BAR_BUTTON
}

/** The trailing group. */
export function trailingWidth(trailing: PlaybackBarTrailing): number {
  switch (trailing) {
    case 'split':
      return SIDE_WIDTH
    case 'armed':
      return ARMED_SEGMENT * ARMED_SEGMENTS + ARMED_OUTLINE
    case 'none':
      return 0
  }
}

/**
 * The plain sum of the three groups and the least gaps between them. It is NOT enough for the
 * centre: the side slots are equal and carry no floor, so `playbackBarFit` also requires each side
 * to fit `playbackBarSideBudget`.
 */
export function estimateRowWidth(host: PlaybackBarHost, fit: PlaybackBarFit): number {
  const trailing = trailingWidth(host.trailing)
  return leftGroupWidth(host.chip) + transportWidth(fit) + trailing + 2 * BAR_GROUP_GAP
}

/**
 * The width each side may use so the transport sits at the row's exact centre: the room minus the
 * transport, halved, minus the gap to the transport. Both sides get the SAME budget.
 */
export function playbackBarSideBudget(width: number, fit: PlaybackBarFit): number {
  return (playbackBarRoom(width) - transportWidth(fit)) / 2 - BAR_GROUP_GAP
}

/**
 * How far the transport sits from the row centre: the two side slots are `SIDE_WIDTH` each, so the
 * centre is the row's own middle; it moves only if the slots differ (half the difference). A group
 * wider than its slot overflows outward and moves nothing, but the fit refuses it (below).
 */
export function playbackBarCentreDrift(): number {
  const start = SIDE_WIDTH
  const end = SIDE_WIDTH
  return Math.abs(start - end) / 2
}

/** True when both side groups fit the equal budget, so no group reaches the transport. */
export function playbackBarIsCentred(width: number, host: PlaybackBarHost, fit: PlaybackBarFit): boolean {
  const budget = playbackBarSideBudget(width, fit)
  return (
    SIDE_WIDTH <= budget && leftGroupWidth(host.chip) <= budget && trailingWidth(host.trailing) <= budget
  )
}

/**
 * Which controls the row keeps at `width`. The jog goes first, then the frame
 * steps; with a clip held the frame steps go first and the clip pair stays.
 * A rung is kept only when BOTH sides fit the equal budget around its transport
 * (the widest side counts twice: the centre is geometric, never pushed).
 */
export function playbackBarFit(width: number, host: PlaybackBarHost): PlaybackBarFit {
  const ladder: readonly PlaybackBarFit[] =
    host.jogIsClip === true
      ? [
          { jog: host.jog, step: host.step },
          { jog: host.jog, step: false },
        ]
      : [
          { jog: host.jog, step: host.step },
          { jog: false, step: host.step },
          { jog: false, step: false },
        ]
  for (const rung of ladder) {
    if (playbackBarIsCentred(width, host, rung)) return rung
  }
  return { jog: host.jogIsClip === true && host.jog, step: false }
}
