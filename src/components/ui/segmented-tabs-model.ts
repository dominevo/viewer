/** `SegmentedTabs`, pure: which press is answered, and when the strip scrolls instead of sharing the width. */
export interface TabOption<T extends string = string> {
  readonly id: T
  readonly label: string
  /** A small number after the label (`Errors 3`); `null`/absent draws none — never a `0` for "unknown". */
  readonly count?: number | null
  readonly disabled?: boolean
  /** Host API 6: a glyph before the label, any key of the icon catalog (`users`, `server`, …). */
  readonly icon?: string
  /** Host API 39: a dot after the label, for a tab holding something unsaved. */
  readonly dot?: boolean
}

/** A press changes the tab only for an enabled tab that is not already the active one. */
export function shouldEmitTab(options: readonly TabOption[], active: string, pressed: string): boolean {
  if (pressed === active) return false
  const option = options.find((o) => o.id === pressed)
  return option !== undefined && option.disabled !== true
}

const SHARE_MAX_TABS = 4
const SHARE_MAX_CHARS = 40

/** Equal shares work for a few short labels; more, or longer, and the strip scrolls. */
export function tabsScroll(options: readonly TabOption[], force?: boolean): boolean {
  if (force !== undefined) return force
  return options.length > SHARE_MAX_TABS || options.reduce((n, o) => n + o.label.length, 0) > SHARE_MAX_CHARS
}

export function tabCountText(count: number | null | undefined): string | null {
  return count === null || count === undefined || !Number.isFinite(count) ? null : String(count)
}

const LABEL_CHAR_PX = 8
const COUNT_CHAR_PX = 7
const TAB_ICON_PX = 16
const TAB_GAP_PX = 8
const TAB_PAD_X_PX = 24
const TRACK_INSET_PX = 6
/** The unsaved dot's side. */
export const TAB_DOT_PX = 6

/** Gap between two tabs in the track (`SPACING.xs`). */
const TAB_BETWEEN_PX = 2

/** Estimated width of one tab sized for its SELECTED (bold) style, so selecting never shifts the layout. */
export function tabNeedPx(option: TabOption, withIcon: boolean): number {
  const count = tabCountText(option.count)
  return (
    TAB_PAD_X_PX +
    option.label.length * LABEL_CHAR_PX +
    (count !== null ? TAB_GAP_PX + count.length * COUNT_CHAR_PX : 0) +
    (option.dot === true ? TAB_GAP_PX + TAB_DOT_PX : 0) +
    (withIcon && option.icon !== undefined ? TAB_ICON_PX + TAB_GAP_PX : 0)
  )
}

/**
 * Shared-width mode: the `flexGrow` of a tab (with `flexBasis: 0`). A tab's horizontal padding is laid out
 * first and only the leftover width is split by grow, so grow is the content width WITHOUT padding: at the
 * threshold (sum of needs equal to the width) every tab then gets exactly its need.
 */
export function tabGrow(option: TabOption, withIcon: boolean, equal = false): number {
  return equal ? 1 : tabNeedPx(option, withIcon) - TAB_PAD_X_PX
}

/**
 * True when ONE equal share (the widest tab's need, times the tab count) fits the strip: then every pill gets
 * the same width. Otherwise the strip falls back to proportional shares, so the longest label never truncates.
 */
export function tabsEqualFit(options: readonly TabOption[], width: number | null, withIcons: boolean): boolean {
  if (width === null || width <= 0 || options.length === 0) return false
  const widest = options.reduce((m, o) => Math.max(m, tabNeedPx(o, withIcons)), 0)
  return widest * options.length <= width - TRACK_INSET_PX - (options.length - 1) * TAB_BETWEEN_PX
}

/** The width the strip allots one tab: its padding, plus its grow share of what the paddings leave over. */
export function tabAllottedPx(option: TabOption, options: readonly TabOption[], width: number, withIcons: boolean): number {
  const available = width - TRACK_INSET_PX - (options.length - 1) * TAB_BETWEEN_PX
  const growSum = options.reduce((n, o) => n + tabGrow(o, withIcons), 0)
  return TAB_PAD_X_PX + ((available - options.length * TAB_PAD_X_PX) * tabGrow(option, withIcons)) / growSum
}

/** True when proportional shares give every tab at least its content width at this measured strip width. */
export function tabsFit(options: readonly TabOption[], width: number, withIcons: boolean): boolean {
  const total = options.reduce((n, o) => n + tabNeedPx(o, withIcons), 0)
  return total <= width - TRACK_INSET_PX - (options.length - 1) * TAB_BETWEEN_PX
}

/**
 * The strip scrolls when the label count or length says so, or when even proportional shares cannot fit
 * every label (without icons) at the measured width: scrolling beats truncating. Unmeasured keeps sharing.
 */
export function tabsScrollAt(options: readonly TabOption[], width: number | null, force?: boolean): boolean {
  if (tabsScroll(options, force)) return true
  if (force !== undefined || width === null || width <= 0) return false
  return !tabsFit(options, width, false)
}

/**
 * Labels beat icons: in a strip that shares its width, icons are drawn only while EVERY tab still fits
 * its label (and count) next to its icon, with the same proportional allotment the strip uses. Narrower,
 * all icons drop and the labels stay; unmeasured (`null`) is "no icons yet" so a phone never flashes
 * truncated labels. The width of the strip does not depend on the icons, so the decision cannot loop.
 * A scrolling strip sizes tabs to content: always fits.
 */
export function tabsShowIcons(options: readonly TabOption[], width: number | null, scroll: boolean): boolean {
  if (!options.some((o) => o.icon !== undefined)) return false
  if (scroll) return true
  if (width === null || width <= 0) return false
  return tabsFit(options, width, true)
}
