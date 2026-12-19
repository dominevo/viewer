/**
 * bar-fit — which of a title-less inner bar's actions fit on one line, and which go behind `⋯`.
 *
 * The camera detail's bar carries ‹, up to two left actions, up to four right ones and three
 * status badges. On a 390 pt phone that is more than the line holds, and a bar must never
 * overflow (planning#915 S8). Pure arithmetic over the bar's own constants, so a spec can state
 * the worst case; the real bar is measured by the same numbers (`ShellTopBar`).
 *
 * Order of give: the quality tier word first (it is a caption, not an action), then the
 * lowest-`priority` actions go into `⋯` one at a time, which costs one slot of its own. The
 * badges never move.
 */
import {
  CARD_ACTION_GLYPH,
  CARD_ACTION_WIDTH,
  GLASS_CAPTIONED_GAP,
  GLASS_CAPTIONED_PADDING,
} from "../components/camera-card-metrics.js";
import { GLASS_BAR, GLASS_BAR_BADGES, GLASS_BAR_COMPACT, SPACING } from "../theme/tokens.js";
import type { ShellActionDecl } from "./shell-frame-types.js";

/** One bar button: the 44 pt platform touch floor (planning#1197). */
export const BAR_HIT = 44;
/** The ‹ hit area. */
export const BAR_BACK_HIT = 44;
/** The inner bar's side padding is `SPACING.lg`; ‹ pulls `SPACING.sm` back into it. */
export const BAR_BACK_PULL = SPACING.sm;
/** What Back takes in a row: the standard bar's disc. The plain chevron (44 pt, pulled left) is the same width by construction. */
const BACK_WIDTH = GLASS_BAR.height;
/** The gap `ShellBar` draws between every child of its row (`styles.bar.gap`), measured on the web build. */
export const BAR_TIGHT_GAP = SPACING.md;
/**
 * The bar's one scale (planning#1197): 20 for an action, 16 for an icon inside a chip, a 32 pt
 * chip inside the 44 pt hit. Every bar glyph is read from here, never a literal at the site.
 */
export const BAR_ICON = 20;
export const BAR_CHIP_ICON = 16;
export const BAR_CHIP_HEIGHT = 32;
/** The word on a pill / badge (the mockup's 13, between `TYPOGRAPHY.size.sm` and `md`). */
export const BAR_CHIP_FONT = 13;
/** The text badge never narrower than this, so a two-letter word is not a sliver. */
export const BAR_BADGE_MIN_WIDTH = 36;
/** A caption's average glyph width at the chip font (rounded up: wrong on the safe side). */
const CAPTION_CHAR_PX = 8;
/** A pill's own padding plus the gap between its icon and text. */
const PILL_CHROME = 2 * SPACING.md + SPACING.sm + 2;
/** A text badge's own padding and border. */
const BADGE_CHROME = 2 * SPACING.md + 2;

/** Width a button takes, caption included. */
export function actionWidth(action: ShellActionDecl): number {
  if (action.caption === undefined) return BAR_HIT;
  const text = action.caption.length * CAPTION_CHAR_PX;
  if (action.appearance === 'badge') return Math.max(BAR_BADGE_MIN_WIDTH, BADGE_CHROME + text);
  return Math.max(BAR_HIT, BAR_CHIP_ICON + PILL_CHROME + text);
}

export interface BarFitInput {
  /** Width the bar's content may use (the window minus the side paddings and insets). */
  readonly available: number;
  /** Left actions, after ‹. */
  readonly left: readonly ShellActionDecl[];
  /** Right actions in display order; `priority` (higher stays) decides what goes behind `⋯`. */
  readonly actions: readonly ShellActionDecl[];
  /** Width of the badges node after the actions (0 = none). */
  readonly rightWidth: number;
  /**
   * Actions that live behind `⋯` whatever the room (the camera switch on a phone): the menu is
   * always drawn, and they close the overflow list after what the fit moved.
   */
  readonly pinned?: readonly ShellActionDecl[];
  /**
   * The right-hand actions, `⋯` and badges are drawn in ONE glass pill (`GlassActionBar`,
   * planning#1219): no gap between them, and the pill's own padding is added once.
   */
  readonly pill?: boolean;
  /** The left actions share ONE glass pill too (planning#1294). */
  readonly leftPill?: boolean;
  /** The left pill is drawn compact (`GLASS_BAR_COMPACT`, planning#1374). */
  readonly leftCompact?: boolean;
}

export interface BarFit {
  readonly inline: readonly ShellActionDecl[];
  readonly overflow: readonly ShellActionDecl[];
  /** Total width the inline controls take (for specs). */
  readonly used: number;
}

/** The glass pill's chrome (`GlassActionBar`): its side padding on both sides plus its edge (`GLASS_BAR`); the badges' own inset in it is `PILL_BADGES_INSET`. */
const PILL_CHROME_X = 2 * GLASS_BAR.padX + GLASS_BAR.edge;
const PILL_BADGES_INSET = 2 * SPACING.sm;

/** A segment of the LEFT glass pill: the 44 pt hit, or its glyph and word when it carries a caption. */
export function glassSegmentWidth(action: ShellActionDecl, compact = false): number {
  const segment = compact ? GLASS_BAR_COMPACT.segment : CARD_ACTION_WIDTH;
  const padding = compact ? GLASS_BAR_COMPACT.captionPadX : GLASS_CAPTIONED_PADDING;
  if (action.caption === undefined) return segment;
  const text = action.caption.length * CAPTION_CHAR_PX;
  const glyph = action.appearance === "badge" ? 0 : CARD_ACTION_GLYPH + GLASS_CAPTIONED_GAP;
  return Math.max(segment, 2 * padding + glyph + text);
}

/** What the bar needs in a row, spacer included at its 0 minimum. */
export function barWidth(
  left: readonly ShellActionDecl[],
  inline: readonly ShellActionDecl[],
  hasOverflow: boolean,
  rightWidth: number,
  pill = false,
  leftPill = false,
  leftCompact = false,
): number {
  if (pill) {
    const leftGroup =
      leftPill && left.length > 0
        ? [left.map((a) => glassSegmentWidth(a, leftCompact)).reduce((sum, w) => sum + w, 0) + PILL_CHROME_X]
        : left.map(actionWidth);
    const leading = [BACK_WIDTH, ...leftGroup];
    const group = [
      // A pill segment is never narrower than its 44 pt hit (a word-only badge included).
      ...inline.map((a) => Math.max(BAR_HIT, actionWidth(a))),
      ...(hasOverflow ? [BAR_HIT] : []),
      ...(rightWidth > 0 ? [rightWidth + (leftCompact ? 2 * GLASS_BAR_BADGES.inset : PILL_BADGES_INSET)] : []),
    ];
    const groupWidth = group.length === 0 ? 0 : group.reduce((sum, w) => sum + w, 0) + PILL_CHROME_X;
    const all = group.length === 0 ? leading : [...leading, groupWidth];
    const gap = leftCompact ? GLASS_BAR_BADGES.gapBar : BAR_TIGHT_GAP;
    return all.reduce((sum, w) => sum + w, 0) + (all.length - 1) * gap;
  }
  const widths = [
    BACK_WIDTH,
    ...left.map(actionWidth),
    ...inline.map(actionWidth),
    ...(hasOverflow ? [BAR_HIT] : []),
    ...(rightWidth > 0 ? [rightWidth] : []),
  ];
  return widths.reduce((sum, w) => sum + w, 0) + (widths.length - 1) * BAR_TIGHT_GAP;
}

/** Drop the lowest-priority action (the later one on a tie). */
function dropLowest(list: readonly ShellActionDecl[]): readonly ShellActionDecl[] {
  let at = 0;
  list.forEach((a, i) => {
    if ((a.priority ?? 0) <= (list[at]?.priority ?? 0)) at = i;
  });
  return list.filter((_, i) => i !== at);
}

export function fitBarActions(input: BarFitInput): BarFit {
  const { available, left, actions, rightWidth } = input;
  const pill = input.pill === true;
  const leftPill = input.leftPill === true;
  const leftCompact = input.leftCompact === true;
  const pinned = input.pinned ?? [];
  let inline = actions;
  while (
    inline.length > 0 &&
    barWidth(left, inline, inline.length < actions.length || pinned.length > 0, rightWidth, pill, leftPill, leftCompact) >
      available
  ) {
    inline = dropLowest(inline);
  }
  // The menu lists what moved in the order the bar declared it, then what is pinned there.
  const overflow = [...actions.filter((a) => !inline.includes(a)), ...pinned];
  return { inline, overflow, used: barWidth(left, inline, overflow.length > 0, rightWidth, pill, leftPill, leftCompact) };
}

/** The title keeps at least this much room before an action moves behind `⋯`. */
const TITLE_MIN_WIDTH = 96;

/**
 * How many of `actions` stay in a row `width` wide; the rest are the `⋯` menu's. Back is a glass
 * disc, the left and right actions each ONE glass pill: a pill's segments touch, so the pill costs
 * its chrome once and 44 pt per segment (planning#1302).
 */
export function inlineActionCount(input: {
  readonly width: number
  readonly actions: number
  readonly hasBack: boolean
  readonly hasLeft: number
}): number {
  const room =
    input.width -
    2 * SPACING.lg -
    (input.hasBack ? GLASS_BAR.height + BAR_TIGHT_GAP : 0) -
    (input.hasLeft > 0 ? input.hasLeft * CARD_ACTION_WIDTH + PILL_CHROME_X + BAR_TIGHT_GAP : 0) -
    TITLE_MIN_WIDTH -
    BAR_TIGHT_GAP -
    PILL_CHROME_X
  const fit = Math.max(1, Math.floor(room / BAR_HIT))
  return input.actions <= fit ? input.actions : Math.max(0, fit - 1)
}
