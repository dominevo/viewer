/**
 * What the playback bar's ONE row can hold at the width it really has
 * (planning#1296).
 *
 * The bar is always a single row, nothing behind a "more" button:
 *
 *   [ LIVE | speed over quality ]   [ -10 | step | play | step | +10 ]   [ record | v ]
 *
 * Its pieces are drawn at fixed points (36 pt buttons, a 42 pt play disc, the
 * 16 pt app gutter) and spread with `space-between` — no grow spacers — so the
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

/** The side buttons of the transport and the export face: 36 pt. */
export const BAR_BUTTON = 36
/** The play / pause disc: 42 pt. */
export const BAR_PLAY = 42
/** The bar's glyph box inside a 36 pt button. */
export const BAR_GLYPH = 20
/** The app gutter on each side of the row. */
export const BAR_GUTTER = 16
/** Below this width the gutter halves: a 240 pt overlay panel has none to spare. */
export const BAR_NARROW_BELOW = 300
export const BAR_GUTTER_NARROW = 8
/** The least gap `space-between` may leave between the three groups. */
export const BAR_GROUP_GAP = 6
/** Gap between a jog button and the transport pill. */
export const BAR_JOG_GAP = 2

/** The LIVE segment of the left group (word + lock), fixed so it can be priced. */
export const LIVE_SEGMENT = 48
/** The speed-over-quality chip segment of the left group. */
export const CHIP_SEGMENT = 44
/** The hairline between the two segments. */
export const SEGMENT_DIVIDER = 1

/** The export split button: the Record face, a hairline, the caret. */
export const EXPORT_FACE = 34
export const EXPORT_CARET = 20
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

/** The left glass group: LIVE, and the chip behind a hairline. */
export function leftGroupWidth(chip: boolean): number {
  return chip ? LIVE_SEGMENT + SEGMENT_DIVIDER + CHIP_SEGMENT : LIVE_SEGMENT
}

/** The transport: play, the frame steps joined to it, the jog beside them. */
export function transportWidth(fit: PlaybackBarFit): number {
  const pill = BAR_PLAY + (fit.step ? 2 * BAR_BUTTON : 0)
  const jog = fit.jog ? 2 * (BAR_BUTTON + BAR_JOG_GAP) : 0
  return pill + jog
}

/** The trailing group. */
export function trailingWidth(trailing: PlaybackBarTrailing): number {
  switch (trailing) {
    case 'split':
      return EXPORT_FACE + SEGMENT_DIVIDER + EXPORT_CARET
    case 'armed':
      return ARMED_SEGMENT * ARMED_SEGMENTS + ARMED_OUTLINE
    case 'none':
      return 0
  }
}

/** The row's width at a fit: the three groups and the least gaps between them. */
export function estimateRowWidth(host: PlaybackBarHost, fit: PlaybackBarFit): number {
  const trailing = trailingWidth(host.trailing)
  const gaps = trailing === 0 ? BAR_GROUP_GAP : 2 * BAR_GROUP_GAP
  return leftGroupWidth(host.chip) + transportWidth(fit) + trailing + gaps
}

/**
 * Which controls the row keeps at `width`. The jog goes first, then the frame
 * steps; with a clip held the frame steps go first and the clip pair stays.
 */
export function playbackBarFit(width: number, host: PlaybackBarHost): PlaybackBarFit {
  const room = playbackBarRoom(width)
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
    if (estimateRowWidth(host, rung) <= room) return rung
  }
  return { jog: host.jogIsClip === true && host.jog, step: false }
}
