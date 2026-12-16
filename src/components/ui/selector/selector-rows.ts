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

/** An option and how deep it sits: 0 for a top-level row, +1 per parent above it. */
export interface SelectorRowEntry {
  readonly option: SelectorOption
  readonly depth: number
}

/**
 * The rows a list of options draws, depth-first: an option, then its children
 * (and theirs) right under it. A list with no `children` comes out unchanged,
 * every row at depth 0, so a flat selector draws as it always did.
 */
export function flattenSelectorOptions(
  options: readonly SelectorOption[],
  depth = 0,
): readonly SelectorRowEntry[] {
  return options.flatMap((option): readonly SelectorRowEntry[] => [
    { option, depth },
    ...flattenSelectorOptions(option.children ?? [], depth + 1),
  ])
}

/** Number of rows over every section, children included. */
export function countSelectorOptions(sections: readonly SelectorSection[]): number {
  return sections.reduce((sum, section) => sum + flattenSelectorOptions(section.options).length, 0)
}

/**
 * A query over a tree of any depth: an option stays when it matches (with its
 * whole subtree) or when a descendant does (then carrying only the matching
 * branches). The shared core filters one level of children; the area tree can
 * be deeper.
 */
export function filterSelectorTree(
  options: readonly SelectorOption[],
  query: string,
): readonly SelectorOption[] {
  if (query.trim() === '') return options
  const out: SelectorOption[] = []
  for (const option of options) {
    const { children, ...self } = option
    if (filterSelectorOptions([self], query).length > 0) {
      out.push(option)
      continue
    }
    const kept = filterSelectorTree(children ?? [], query)
    if (kept.length > 0) out.push({ ...option, children: kept })
  }
  return out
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
    .map((section) => ({ ...section, options: filterSelectorTree(section.options, query) }))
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

/** From this many rows a selector draws a windowed list instead of mounting every row. */
export const SELECTOR_VIRTUALISE_AT = 60

/** Whether the list is windowed: `true` / `false` are the owner's word, `auto` the row count's. */
export function selectorVirtualised(
  sections: readonly SelectorSection[],
  virtualise: boolean | 'auto' | undefined,
): boolean {
  if (virtualise === true || virtualise === false) return virtualise
  return countSelectorOptions(sections) >= SELECTOR_VIRTUALISE_AT
}

/** One line of a windowed list: a group's header or an option. */
export type SelectorListRow =
  | { readonly kind: 'header'; readonly key: string; readonly section: SelectorSection }
  | {
      readonly kind: 'option'
      readonly key: string
      readonly sectionId: string
      readonly option: SelectorOption
      readonly depth: number
      readonly selected: boolean
    }

/**
 * The flat rows of every section, in order: a titled section opens with its header. A section
 * with no title (a flat selector) has none.
 */
export function buildSelectorRows(
  sections: readonly SelectorSection[],
  showTitle: (section: SelectorSection) => boolean,
): readonly SelectorListRow[] {
  return sections.flatMap((section): readonly SelectorListRow[] => [
    ...(showTitle(section) ? [{ kind: 'header' as const, key: `h:${section.id}`, section }] : []),
    ...flattenSelectorOptions(section.options).map(
      ({ option, depth }): SelectorListRow => ({
        kind: 'option',
        key: `o:${section.id}:${option.value}`,
        sectionId: section.id,
        option,
        depth,
        selected: section.selected.includes(option.value),
      }),
    ),
  ])
}

/** The values a "select all" over these sections ticks: every row that is not disabled. */
export function selectableSelectorValues(sections: readonly SelectorSection[]): readonly string[] {
  const out = new Set<string>()
  for (const section of sections) {
    for (const { option } of flattenSelectorOptions(section.options)) {
      if (option.disabled !== true) out.add(option.value)
    }
  }
  return [...out]
}

/** `current` with every selectable value of `sections` added; what was ticked stays ticked. */
export function selectAllSelectorValues(
  current: readonly string[],
  sections: readonly SelectorSection[],
): readonly string[] {
  const have = new Set(current)
  return [...current, ...selectableSelectorValues(sections).filter((value) => !have.has(value))]
}

/** `current` without the values of `sections`: a group's Clear leaves the other groups' ticks. */
export function clearSelectorSectionValues(
  current: readonly string[],
  sections: readonly SelectorSection[],
): readonly string[] {
  const drop = new Set(flattenSelectorSectionValues(sections))
  return current.filter((value) => !drop.has(value))
}

function flattenSelectorSectionValues(sections: readonly SelectorSection[]): readonly string[] {
  return sections.flatMap((section) => flattenSelectorOptions(section.options).map((e) => e.option.value))
}

/** Whether every selectable row of the section is ticked (the group's button then reads Clear). */
export function selectorSectionAllTicked(section: SelectorSection): boolean {
  const values = selectableSelectorValues([section])
  return values.length > 0 && values.every((value) => section.selected.includes(value))
}

/** A group with this many rows or more starts collapsed (the old device picker's rule). */
export const SELECTOR_COLLAPSE_AT = 8

/**
 * Whether a titled group is open. The operator's own toggle wins; otherwise a small group is open,
 * a big one is closed unless a search is running (the result IS what they asked to see) or it holds
 * a ticked row.
 */
export function selectorSectionExpanded(
  section: SelectorSection,
  toggles: ReadonlyMap<string, boolean>,
  searching: boolean,
): boolean {
  const own = toggles.get(section.id)
  if (own !== undefined) return own
  if (searching || selectorSectionSelectedCount(section) > 0) return true
  return countSelectorOptions([section]) < SELECTOR_COLLAPSE_AT
}

/** How many of the group's OWN rows are ticked (never the whole selector's count). */
export function selectorSectionSelectedCount(section: SelectorSection): number {
  return flattenSelectorOptions(section.options).filter((e) => section.selected.includes(e.option.value)).length
}

/** The sections with the collapsed ones drawn as a header only (their rows are not mounted). */
export function withCollapsedSections(
  sections: readonly SelectorSection[],
  collapsed: ReadonlySet<string>,
): readonly SelectorSection[] {
  return sections.map((section) => (collapsed.has(section.id) ? { ...section, options: [] } : section))
}
