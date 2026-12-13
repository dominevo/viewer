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
