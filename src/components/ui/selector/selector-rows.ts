/**
 * The viewer renderer's own decisions over the shared selector core
 * (`@dominevo/ui-library/headless`), pure: which sections and rows a query
 * leaves, which body the list draws, what a row announces, when the surface
 * closes. The behaviour itself (filtering, the search threshold, toggling,
 * the roles table, sheet or popover) is the core's and is only called here.
 */
import {
  filterSelectorOptions,
  isSearchable,
  selectorA11y,
  shouldRenderSelector,
  type SelectorKind,
  type SelectorNativeRole,
  type SelectorOption,
  type SelectorPresentation,
} from '@dominevo/ui-library/headless'

/** The kinds drawn as a list of rows (the date kinds have their own body). */
export type SelectorListKind = Extract<SelectorKind, 'single' | 'multi' | 'menu'>

/** How far the source of the options got: an unanswered source is not an empty one. */
export type SelectorSourceState = 'ready' | 'loading' | 'failed'

/** One titled list of rows, with the values ticked in it. */
export interface SelectorSection {
  readonly id: string
  /** Absent for a selector that is one flat list. */
  readonly title?: string
  /** A line above the list saying what a pick does. */
  readonly hint?: string
  readonly options: readonly SelectorOption[]
  readonly selected: readonly string[]
}

/** What the list draws in place of rows, or `rows`. */
export type SelectorBody = 'loading' | 'failed' | 'empty' | 'noMatches' | 'rows'

/** Number of options over every section. */
export function countSelectorOptions(sections: readonly SelectorSection[]): number {
  return sections.reduce((sum, section) => sum + section.options.length, 0)
}

/**
 * The sections a query leaves. Without a query every section stays, an empty
 * one included; with one, a section with no match is dropped whole so its
 * title does not head nothing.
 */
export function visibleSelectorSections(
  sections: readonly SelectorSection[],
  query: string,
): readonly SelectorSection[] {
  if (query.trim() === '') return sections
  return sections
    .map((section) => ({ ...section, options: filterSelectorOptions(section.options, query) }))
    .filter((section) => section.options.length > 0)
}

/** Whether the surface shows a search box: the core's threshold, over every section. */
export function selectorSearchShown(
  sections: readonly SelectorSection[],
  searchable: boolean | 'auto' | undefined,
): boolean {
  return isSearchable(countSelectorOptions(sections), searchable)
}

/** Loading, failed, empty and "no match" are four different bodies; rows otherwise. */
export function selectorBody(
  state: SelectorSourceState,
  sections: readonly SelectorSection[],
  visible: readonly SelectorSection[],
): SelectorBody {
  if (state === 'loading') return 'loading'
  if (state === 'failed') return 'failed'
  if (countSelectorOptions(sections) === 0) return 'empty'
  if (countSelectorOptions(visible) === 0) return 'noMatches'
  return 'rows'
}

/**
 * A section's title is drawn unless it would repeat the sheet's own title: a
 * sheet already says what it is, a popover has no title of its own.
 */
export function selectorSectionTitleShown(
  presentation: SelectorPresentation,
  sectionCount: number,
  title: string | undefined,
  surfaceLabel: string,
): boolean {
  if (title === undefined || title === '') return false
  if (presentation === 'popover') return true
  return sectionCount > 1 || title !== surfaceLabel
}

export interface SelectorRowAccessibility {
  readonly role: SelectorNativeRole
  readonly state: {
    /** Absent for a menu row, which has no on/off state. */
    readonly checked?: boolean
    readonly disabled: boolean
  }
}

/** A row's role and state, from the core's roles table: a tick box and a radio are both `checked`. */
export function selectorRowAccessibility(
  kind: SelectorListKind,
  selected: boolean,
  disabled: boolean,
): SelectorRowAccessibility {
  const role = selectorA11y(kind).nativeRowRole
  if (kind === 'multi' || kind === 'single') return { role, state: { checked: selected, disabled } }
  return { role, state: { disabled } }
}

/** A single choice and a menu row close the surface; a tick does not. */
export function selectorClosesOnPick(kind: SelectorListKind): boolean {
  return kind !== 'multi'
}

/**
 * A selector with one answered option is not drawn, unless something is
 * ticked: a narrowing the operator could then not undo would be worse than a
 * one-row list.
 */
export function selectorTriggerShown(
  state: SelectorSourceState,
  optionCount: number,
  selectedCount: number,
): boolean {
  if (state !== 'ready') return true
  return shouldRenderSelector(optionCount) || selectedCount > 0
}
