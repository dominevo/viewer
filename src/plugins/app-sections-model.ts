/**
 * app-sections-model — the pure half of the kit's `AppSections` (host API 4, planning#960):
 * which sections are valid, whether the kit draws a Settings entry, which chrome (bottom bar, nothing) the app gets, and which section is active. Nothing here renders.
 */

/**
 * An app has at most this many sections of its own (4 before host API 26, 5 before 32; the kit exports it as
 * `KIT_MAX_APP_SECTIONS`). Settings is the kit's: an entry beside them while the bar has room, a toolbar action otherwise.
 */
export const MAX_APP_SECTIONS = 6
/** The bar never holds more entries than this, Settings included. */
export const MAX_BAR_ENTRIES = 6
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
 * More than 6 sections, a missing icon, a duplicate id or the reserved Settings id throws in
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

/** Where Settings lives: nowhere, an entry of the bar, or a toolbar action that opens it as a pushed screen. */
export type SettingsPlacement = 'none' | 'entry' | 'action'

export interface SettingsPlacementInput {
  readonly sectionCount: number
  readonly settingsVisible: boolean
}

/**
 * The ONE rule for "is Settings an entry or an action": an entry while the bar exists (two sections
 * or more) and has room for it; an action for a one-section app (no bar) and when the sections
 * already fill the bar.
 */
export function settingsPlacement(input: SettingsPlacementInput): SettingsPlacement {
  if (!input.settingsVisible) return 'none'
  if (input.sectionCount <= 1 || input.sectionCount + 1 > MAX_BAR_ENTRIES) return 'action'
  return 'entry'
}

export interface AppChrome {
  /** `none`: no selector (one section, or a pushed screen hides it). */
  readonly nav: 'none' | 'bottom'
  /** Settings is a toolbar action of the app, not an entry (`settingsPlacement`). */
  readonly settingsAsAction: boolean
}

export interface AppChromeInput extends SettingsPlacementInput {
  readonly hiddenCount: number
  /** Settings is the screen shown now; as an action it is a pushed screen, so it hides the bar. */
  readonly settingsOpen?: boolean
}

export function chromeFor(input: AppChromeInput): AppChrome {
  const settingsAsAction = settingsPlacement(input) === 'action'
  const pushed = input.hiddenCount > 0 || (settingsAsAction && input.settingsOpen === true)
  return { nav: input.sectionCount <= 1 || pushed ? 'none' : 'bottom', settingsAsAction }
}

/**
 * Whether a selection is kept for the next mount. A pushed Settings over a bar is not: Back returns to
 * the section it was opened from, which a remount would have forgotten, so the remount lands on that
 * section instead. A one-section app keeps it, its Back has only one place to go.
 */
export function remembersSection(input: SettingsPlacementInput & { readonly id: string }): boolean {
  return !(input.id === SETTINGS_SECTION_ID && input.settingsVisible && settingsPushedOverBar(input.sectionCount))
}

/** With this many sections Settings, when it has content, is a screen pushed over a bar (not an entry, not a one-section app's). */
export function settingsPushedOverBar(sectionCount: number): boolean {
  return sectionCount > 1 && settingsPlacement({ sectionCount, settingsVisible: true }) === 'action'
}

/**
 * Where Back leaves a pushed Settings: the section it was opened from, else `initial`, else the first.
 * `undefined` when the app has no section: there is nowhere to go back to, so no Back is offered.
 */
export function settingsBackTarget(input: { readonly returnTo: string | undefined; readonly initial: string | undefined; readonly sections: readonly { readonly id: string }[] }): string | undefined {
  if (input.sections.length === 0) return undefined
  return resolveActive({ restored: input.returnTo, initial: input.initial, entries: input.sections })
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
