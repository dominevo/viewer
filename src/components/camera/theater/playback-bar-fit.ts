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
export const LIVE_SEGMENT = 40
/** The speed-over-quality chip segment of the left group. */
export const CHIP_SEGMENT = 32

/** The centred transport is drawn this much bigger than the side pills (planning#1374). */
export const CENTRE_SCALE = 1.2

/** The transport button (and play disc) at a ladder size: 20% over the side segment. */
export function centreButton(button: number = BAR_BUTTON): number {
  return Math.round(button * CENTRE_SCALE)
}

/** The transport's glyph: the bar glyph, 20% bigger. */
export const CENTRE_GLYPH = Math.round(BAR_GLYPH * CENTRE_SCALE)

/** The transport pill's height: its buttons plus the same inset the side pills carry. */
export function centreGroupHeight(button: number = BAR_BUTTON): number {
  return centreButton(button) + (BAR_GROUP_HEIGHT - BAR_BUTTON)
}
/** A hairline between two sub-groups of a pill, with its margins (`GLASS_BAR.divider`). */
export const SEGMENT_DIVIDER = 1 + 2 * GLASS_BAR.divider.marginX

/**
 * The COMPACT export split button (the Record face, a hairline, the caret): the old pill, narrower
 * than the left twin. The row draws it only off-centre, where it keeps a control centring would cost.
 */
export const EXPORT_FACE = 32
export const EXPORT_CARET = 18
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

/** The smallest button the bar shrinks to so that all five transport buttons fit (planning#1337). */
export const BAR_BUTTON_MIN = 30

/** True when the buttons were shrunk below the standard: LIVE is then an icon, no word. */
export function playbackBarCompact(button: number): boolean {
  return button < BAR_BUTTON
}

/** The LIVE / Record segment: its own width at the standard size, one button when shrunk. */
export function liveSegmentWidth(button: number): number {
  return playbackBarCompact(button) ? button : LIVE_SEGMENT
}

/** The chip / caret segment: its own width at the standard size, one button when shrunk. */
export function chipSegmentWidth(button: number): number {
  return playbackBarCompact(button) ? button : CHIP_SEGMENT
}

/** The width of each side slot (the twin pills) at a button size. */
export function sideWidth(button: number = BAR_BUTTON): number {
  return 2 * BAR_GROUP_PAD + liveSegmentWidth(button) + SEGMENT_DIVIDER + chipSegmentWidth(button)
}

/** The left glass group: LIVE, and the chip behind a hairline, in one pill. */
export function leftGroupWidth(chip: boolean, button: number = BAR_BUTTON): number {
  return 2 * BAR_GROUP_PAD + (chip ? sideWidth(button) - 2 * BAR_GROUP_PAD : liveSegmentWidth(button))
}

/** The transport: ONE pill holding play, the frame steps either side and the jog outside them. */
export function transportWidth(fit: PlaybackBarFit, button: number = BAR_BUTTON): number {
  const segments = 1 + (fit.step ? 2 : 0) + (fit.jog ? 2 : 0)
  return 2 * BAR_GROUP_PAD + segments * centreButton(button)
}

/** The trailing group. */
export function trailingWidth(
  trailing: PlaybackBarTrailing,
  button: number = BAR_BUTTON,
  compact = false,
): number {
  switch (trailing) {
    case 'split':
      return compact ? 2 * BAR_GROUP_PAD + EXPORT_FACE + SEGMENT_DIVIDER + EXPORT_CARET : sideWidth(button)
    case 'armed':
      return button * ARMED_SEGMENTS + ARMED_OUTLINE
    case 'none':
      return 0
  }
}

/**
 * The plain sum of the three groups and the least gaps between them. It is NOT enough for the
 * centre: the side slots are equal and carry no floor, so `playbackBarFit` also requires each side
 * to fit `playbackBarSideBudget`.
 */
export function estimateRowWidth(
  host: PlaybackBarHost,
  fit: PlaybackBarFit,
  button: number = BAR_BUTTON,
  compactTrailing = false,
): number {
  const trailing = trailingWidth(host.trailing, button, compactTrailing)
  return leftGroupWidth(host.chip, button) + transportWidth(fit, button) + trailing + 2 * BAR_GROUP_GAP
}

/**
 * The width each side may use so the transport sits at the row's exact centre: the room minus the
 * transport, halved, minus the gap to the transport. Both sides get the SAME budget.
 */
export function playbackBarSideBudget(
  width: number,
  fit: PlaybackBarFit,
  button: number = BAR_BUTTON,
): number {
  return (playbackBarRoom(width) - transportWidth(fit, button)) / 2 - BAR_GROUP_GAP
}

/**
 * The width of BOTH side slots: the wider of the two groups actually drawn (an absent chip or an
 * absent trailing group does not bind it). The slots are equal, so the transport is centred.
 */
export function playbackBarSlotWidth(host: PlaybackBarHost, button: number = BAR_BUTTON): number {
  return Math.max(leftGroupWidth(host.chip, button), trailingWidth(host.trailing, button))
}

/**
 * How far the transport's centre sits from the row's centre, from the drawn widths: two
 * non-shrinking slots of `playbackBarSlotWidth` around the transport under `space-between`. When
 * they fit, the transport takes the middle; when they do not, they push it off.
 */
export function playbackBarCentreOffset(
  width: number,
  host: PlaybackBarHost,
  fit: PlaybackBarFit,
  button: number = BAR_BUTTON,
): number {
  const room = playbackBarRoom(width)
  const slot = playbackBarSlotWidth(host, button)
  const transport = transportWidth(fit, button)
  const transportStart = slot + Math.max(0, (room - 2 * slot - transport) / 2)
  return transportStart + transport / 2 - room / 2
}

/** True when both side groups fit the equal budget, so no group reaches the transport. */
export function playbackBarIsCentred(
  width: number,
  host: PlaybackBarHost,
  fit: PlaybackBarFit,
  button: number = BAR_BUTTON,
): boolean {
  const budget = playbackBarSideBudget(width, fit, button)
  return playbackBarSlotWidth(host, button) <= budget
}

/** What the row keeps and how big its buttons are drawn. */
export interface PlaybackBarMetrics {
  readonly fit: PlaybackBarFit
  /** The transport button, and the side segments when shrunk: 36 where it fits, down to 30. */
  readonly button: number
  /**
   * True when the transport is at the row's exact centre (equal side slots). False only when
   * centring would DROP a control the plain sum still fits: the row then keeps the controls and
   * lays the sides out at their own widths, off-centre.
   */
  readonly centred: boolean
}

/** The two side slot widths: equal when centred, each side's own drawn width otherwise. */
export function playbackBarSlotWidths(
  host: PlaybackBarHost,
  metrics: PlaybackBarMetrics,
): { readonly start: number; readonly end: number } {
  if (metrics.centred) {
    const both = playbackBarSlotWidth(host, metrics.button)
    return { start: both, end: both }
  }
  return {
    start: leftGroupWidth(host.chip, metrics.button),
    end: trailingWidth(host.trailing, metrics.button, true),
  }
}

/** The number of transport controls a fit keeps (the jog and the steps are a pair each). */
function keptControls(fit: PlaybackBarFit): number {
  return (fit.jog ? 2 : 0) + (fit.step ? 2 : 0)
}

function fitLadder(host: PlaybackBarHost): readonly PlaybackBarFit[] {
  return host.jogIsClip === true
    ? [
        { jog: host.jog, step: host.step },
        { jog: host.jog, step: false },
      ]
    : [
        { jog: host.jog, step: host.step },
        { jog: false, step: host.step },
        { jog: false, step: false },
      ]
}

/**
 * Which controls the row keeps at `width`. The jog goes first, then the frame
 * steps; with a clip held the frame steps go first and the clip pair stays.
 * A rung is kept only when BOTH sides fit the equal budget around its transport
 * (the widest side counts twice: the centre is geometric, never pushed).
 */
export function playbackBarFit(width: number, host: PlaybackBarHost): PlaybackBarFit {
  return playbackBarMetrics(width, host).fit
}

/**
 * The fit AND the button size. Each rung is tried at the standard button first, then smaller down
 * to `BAR_BUTTON_MIN`: the first rung that is centred at some size wins, so all five buttons are
 * kept (smaller) before a control is dropped. Derived from the width, never per device.
 */
export function playbackBarMetrics(width: number, host: PlaybackBarHost): PlaybackBarMetrics {
  const ladder = fitLadder(host)
  const floor: PlaybackBarFit = { jog: host.jogIsClip === true && host.jog, step: false }
  const centred = centredMetrics(width, host, ladder, floor)
  // Never drop a control the plain sum still fits: whenever it keeps MORE than the centred result,
  // keep them at the standard size with the compact pills and let the sides sit at their own widths
  // (the transport is then off-centre).
  // The 20% bigger transport (planning#1374) costs room, so the plain fit also steps the button down.
  const room = playbackBarRoom(width)
  for (const rung of ladder) {
    if (keptControls(rung) <= keptControls(centred.fit)) break
    for (let button = BAR_BUTTON; button >= BAR_BUTTON_MIN; button--) {
      if (estimateRowWidth(host, rung, button, true) <= room) return { fit: rung, button, centred: false }
    }
  }
  return centred
}

function centredMetrics(
  width: number,
  host: PlaybackBarHost,
  ladder: readonly PlaybackBarFit[],
  floor: PlaybackBarFit,
): PlaybackBarMetrics {
  for (const rung of ladder) {
    for (let button = BAR_BUTTON; button >= BAR_BUTTON_MIN; button--) {
      if (playbackBarIsCentred(width, host, rung, button)) return { fit: rung, button, centred: true }
    }
  }
  return { fit: floor, button: BAR_BUTTON, centred: true }
}
