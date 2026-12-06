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
import { SPACING } from "../theme/tokens.js";
import type { ShellActionDecl } from "./shell-frame-types.js";

/** One icon button. */
export const BAR_HIT = 40;
/** The ‹ hit area. */
export const BAR_BACK_HIT = 44;
/** The inner bar's side padding is `SPACING.lg`; ‹ pulls `SPACING.sm` back into it. */
export const BAR_BACK_PULL = SPACING.sm;
/** The gap of the title-less bar. */
export const BAR_TIGHT_GAP = SPACING.sm;
/** A caption's average glyph width at `TYPOGRAPHY.size.sm` (rounded up: wrong on the safe side). */
const CAPTION_CHAR_PX = 8;
/** A captioned button's own padding plus the gap between its icon and text. */
const CAPTION_CHROME = 2 * SPACING.sm + SPACING.sm;
const ICON = 22;

/** Width a button takes, caption included. */
export function actionWidth(action: ShellActionDecl): number {
  if (action.caption === undefined) return BAR_HIT;
  return Math.max(BAR_HIT, ICON + CAPTION_CHROME + action.caption.length * CAPTION_CHAR_PX);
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
}

export interface BarFit {
  readonly inline: readonly ShellActionDecl[];
  readonly overflow: readonly ShellActionDecl[];
  /** Total width the inline controls take (for specs). */
  readonly used: number;
}

/** What the bar needs in a row, spacer included at its 0 minimum. */
export function barWidth(
  left: readonly ShellActionDecl[],
  inline: readonly ShellActionDecl[],
  hasOverflow: boolean,
  rightWidth: number,
): number {
  const widths = [
    BAR_BACK_HIT - BAR_BACK_PULL,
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
  let inline = actions;
  while (
    inline.length > 0 &&
    barWidth(left, inline, inline.length < actions.length, rightWidth) > available
  ) {
    inline = dropLowest(inline);
  }
  // The menu lists what moved in the order the bar declared it.
  const overflow = actions.filter((a) => !inline.includes(a));
  return { inline, overflow, used: barWidth(left, inline, overflow.length > 0, rightWidth) };
}

/** The title keeps at least this much room before an action moves behind `⋯`. */
const TITLE_MIN_WIDTH = 96;

/** How many of `actions` stay in a row `width` wide; the rest are the `⋯` menu's. */
export function inlineActionCount(input: {
  readonly width: number
  readonly actions: number
  readonly hasBack: boolean
  readonly hasLeft: number
}): number {
  const room =
    input.width -
    2 * SPACING.lg -
    (input.hasBack ? BAR_BACK_HIT : 0) -
    input.hasLeft * (BAR_HIT + SPACING.md) -
    TITLE_MIN_WIDTH
  const fit = Math.max(1, Math.floor((room + SPACING.md) / (BAR_HIT + SPACING.md)))
  return input.actions <= fit ? input.actions : Math.max(0, fit - 1)
}

