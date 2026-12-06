/**
 * app-sections-model — the pure half of the kit's `AppSections` (host API 4, planning#960):
 * which sections are valid, whether the kit draws a Settings entry, which chrome (bottom bar, side
 * list, nothing) the app gets, and which section is active. Nothing here renders.
 */

/** An app has at most this many sections of its own; Settings is the kit's, on top of them. */
export const MAX_APP_SECTIONS = 4
/** From this window width the sections are a side list instead of the bottom bar (and tables get real columns). */
export const SIDE_LIST_MIN_WIDTH = 720
/** The id of the Settings entry the kit appends; an app cannot use it for a section of its own. */
export const SETTINGS_SECTION_ID = 'settings'

export interface SectionDecl {
  readonly id: string
  readonly label: string
  /** A `KitIconName`; a section without one is refused in development. */
  readonly icon: string
  readonly badge?: boolean | number
}

export interface SectionCheck<S extends SectionDecl> {
  readonly sections: readonly S[]
  readonly problems: readonly string[]
}

/**
 * More than 4 sections, a missing icon, a duplicate id or the reserved Settings id throws in
 * development; in production the bad section is dropped (or the list truncated) and the problem is
 * returned for the caller to log.
 */
export function checkSections<S extends SectionDecl>(sections: readonly S[], opts: { readonly dev: boolean }): SectionCheck<S> {
  const problems: string[] = []
  const kept: S[] = []
  const seen = new Set<string>()
  for (const section of sections) {
    if (section.id === SETTINGS_SECTION_ID) problems.push(`section id "${SETTINGS_SECTION_ID}" is reserved for the Settings entry`)
    else if (seen.has(section.id)) problems.push(`duplicate section id "${section.id}"`)
    else if (section.icon.trim() === '') problems.push(`section "${section.id}" has no icon`)
    else {
      seen.add(section.id)
      kept.push(section)
    }
  }
  if (sections.length > MAX_APP_SECTIONS) problems.push(`an app has at most ${String(MAX_APP_SECTIONS)} sections, got ${String(sections.length)}`)
  if (opts.dev && problems.length > 0) throw new Error(`AppSections: ${problems.join('; ')}`)
  return { sections: kept.slice(0, MAX_APP_SECTIONS), problems }
}

/** The Settings entry exists only when the user has something in it: app rows, or the schema form for an admin. */
export function settingsEntryVisible(input: { readonly hasRender: boolean; readonly hasSchema: boolean; readonly isAdmin: boolean }): boolean {
  return input.hasRender || (input.hasSchema && input.isAdmin)
}

export function layoutFor(width: number): 'bottom' | 'side' {
  return width >= SIDE_LIST_MIN_WIDTH ? 'side' : 'bottom'
}

export interface AppChrome {
  /** `none`: no selector (one section, or a pushed screen hides it). */
  readonly nav: 'none' | 'bottom' | 'side'
  /** One section only: Settings is then a toolbar action of the app, not an entry. */
  readonly settingsAsAction: boolean
}

export function chromeFor(input: { readonly sectionCount: number; readonly settingsVisible: boolean; readonly hiddenCount: number; readonly width: number }): AppChrome {
  if (input.sectionCount <= 1) return { nav: 'none', settingsAsAction: input.settingsVisible }
  if (input.hiddenCount > 0) return { nav: 'none', settingsAsAction: false }
  return { nav: layoutFor(input.width), settingsAsAction: false }
}

/** The app's sections in order, then Settings when it has content. */
export function sectionEntries<S extends SectionDecl>(sections: readonly S[], settingsVisible: boolean): readonly (S | { readonly id: typeof SETTINGS_SECTION_ID })[] {
  return settingsVisible ? [...sections, { id: SETTINGS_SECTION_ID }] : sections
}

/** The section to show: the restored one, else `initial`, else the first; an id that is not an entry any more is skipped. */
export function resolveActive(input: {
  readonly restored: string | undefined
  readonly initial: string | undefined
  readonly entries: readonly { readonly id: string }[]
}): string {
  const has = (id: string | undefined): id is string => id !== undefined && input.entries.some((e) => e.id === id)
  if (has(input.restored)) return input.restored
  if (has(input.initial)) return input.initial
  return input.entries[0]?.id ?? ''
}

/** The pushed screens that asked for the selector to hide, one entry per owner. */
export function toggleHidden(owners: readonly string[], owner: string, hidden: boolean): readonly string[] {
  if (hidden) return owners.includes(owner) ? owners : [...owners, owner]
  return owners.filter((o) => o !== owner)
}

/** The active section per app, kept for as long as the host process lives (a remount and a deep link return to it). */
const restored = new Map<string, string>()

export function restoreActiveSection(stateKey: string): string | undefined {
  return restored.get(stateKey)
}

export function rememberActiveSection(stateKey: string, id: string): void {
  restored.set(stateKey, id)
}

export function forgetActiveSections(): void {
  restored.clear()
}
