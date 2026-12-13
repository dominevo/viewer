/** `SegmentedTabs`, pure: which press is answered, and when the strip scrolls instead of sharing the width. */
export interface TabOption<T extends string = string> {
  readonly id: T
  readonly label: string
  /** A small number after the label (`Errors 3`); `null`/absent draws none — never a `0` for "unknown". */
  readonly count?: number | null
  readonly disabled?: boolean
  /** Host API 6: a glyph before the label, any key of the icon catalog (`users`, `server`, …). */
  readonly icon?: string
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

/**
 * Labels beat icons: in a strip that shares its width, icons are drawn only while EVERY tab still fits
 * its label (and count) next to its icon. Narrower, all icons drop and the labels stay; unmeasured
 * (`null`) is "no icons yet" so a phone never flashes truncated labels. The width of the strip does not
 * depend on the icons, so the decision cannot loop. A scrolling strip sizes tabs to content: always fits.
 */
export function tabsShowIcons(options: readonly TabOption[], width: number | null, scroll: boolean): boolean {
  if (!options.some((o) => o.icon !== undefined)) return false
  if (scroll) return true
  if (width === null || width <= 0) return false
  const share = (width - TRACK_INSET_PX - (options.length - 1) * 2) / options.length
  return options.every((o) => {
    const count = tabCountText(o.count)
    const need =
      TAB_PAD_X_PX + o.label.length * LABEL_CHAR_PX + (count !== null ? TAB_GAP_PX + count.length * COUNT_CHAR_PX : 0) +
      (o.icon !== undefined ? TAB_ICON_PX + TAB_GAP_PX : 0)
    return need <= share
  })
}
