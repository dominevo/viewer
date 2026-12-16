/**
 * Selector — the viewer's renderer of the one selector standard, over the
 * shared headless core (`@dominevo/ui-library/headless`): the same kinds,
 * option shape, search threshold, "All" / "Clear" rule and presentation rule
 * as the web `Selector`.
 *
 *  - `single`: a tap picks, commits and closes; the current value carries a
 *    check mark.
 *  - `multi`: every tick applies at once to the owner's state; the selector
 *    never saves anything itself. `emptyMeans: 'all'` (a filter) shows All,
 *    pressed while nothing is ticked; `'none'` (a pick list) shows Clear once
 *    something is.
 *  - `menu`: rows run and close.
 *
 * `trigger="chip"` draws the kit's {@link FilterChip}; `trigger="none"` leaves
 * the trigger to the caller, which controls `open` and passes the `anchor`.
 * It opens in {@link SelectorSurface}: a sheet on a compact window, a popover
 * on the trigger otherwise.
 */
import type { ViewInstance } from 'react-native'
import React, { useEffect, useRef, useState } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import {
  selectorHeaderAction,
  toggleSelectorValue,
  useSelector,
  type SelectorEmptyMeans,
  type SelectorGroup,
  type SelectorLabels,
  type SelectorOption,
} from '@dominevo/ui-library/headless'

import { SPACING } from '../../../theme/tokens.js'
import { FilterChip, type FilterChipIcon } from '../FilterChip.js'
import type { AnchorRect, DropdownAlign } from '../dropdown-placement.js'
import { SelectorList, type SelectorIconRenderer } from './SelectorList.js'
import { SelectorSurface } from './SelectorSurface.js'
import {
  clearSelectorSectionValues,
  countSelectorOptions,
  flattenSelectorOptions,
  selectAllSelectorValues,
  selectorVirtualised,
  visibleSelectorSections,
  selectorClosesOnPick,
  selectorSectionExpanded,
  selectorSearchShown,
  selectorTriggerShown,
  type SelectorSection,
  type SelectorSourceState,
} from './selector-rows.js'
import { useSelectorLabels } from './use-selector-labels.js'
import { useSelectorPresentation } from './use-selector-presentation.js'

export type SelectorTrigger = 'chip' | 'none'

interface SelectorBaseProps {
  /** Title of the sheet, accessible name of the popover, text of the chip. */
  readonly label: string
  /** One flat list … */
  readonly options?: readonly SelectorOption[]
  /** … or titled groups. */
  readonly groups?: readonly SelectorGroup[]
  /** An unanswered source is not an empty one. */
  readonly state?: SelectorSourceState
  readonly onRetry?: () => void
  /** Default `auto`: a search box from the shared threshold up. */
  readonly searchable?: boolean | 'auto'
  readonly trigger?: SelectorTrigger
  /** Controlled open state, for `trigger="none"`. */
  readonly open?: boolean
  readonly onOpenChange?: (open: boolean) => void
  /** The caller's trigger box, for `trigger="none"`. */
  readonly anchor?: AnchorRect | null
  readonly disabled?: boolean
  /** A glyph before the chip's text. */
  readonly triggerIcon?: FilterChipIcon
  /** The chip's answer when the caller words it itself ("All", "2 selected", "Loading…"). */
  readonly triggerValue?: string
  readonly align?: DropdownAlign
  readonly minWidth?: number
  readonly estimatedHeight?: number
  /** Text of a list with no rows at all. */
  readonly emptyMessage?: string
  /** On the trigger's wrapper; rows carry `<testID>-option-<value>`. */
  readonly testID?: string
  /** Maps an option's `iconId` to a glyph of the app's own set (an icon is data). */
  readonly renderOptionIcon?: SelectorIconRenderer
  /**
   * Whether the chip reads as narrowing. Default: something is picked. A single
   * choice whose resting answer is itself a pick ("All") says `false` there.
   */
  readonly active?: boolean
  /** Window the rows (hundreds of cameras): default `auto`, from the shared row count up. */
  readonly virtualise?: boolean | 'auto'
  /** Words of this one selector that the shared ones do not fit ("No node matches."). */
  readonly labelOverrides?: Partial<SelectorLabels>
  /** Controls under the search row (filter chips, a count): the owner narrows `groups` itself. */
  readonly toolbar?: React.ReactNode
  /** Titled groups fold behind a chevron; a big one starts folded (a search or a tick opens it). */
  readonly collapsible?: boolean
  /** The owner runs its own search: a running one opens every group. */
  readonly searching?: boolean
  /** A line under the list. */
  readonly footer?: React.ReactNode
}

export type SelectorProps =
  | (SelectorBaseProps & {
      readonly kind: 'single'
      readonly value: string | null
      readonly onChange: (value: string) => void
    })
  | (SelectorBaseProps & {
      readonly kind: 'multi'
      readonly value: readonly string[]
      readonly onChange: (value: readonly string[]) => void
      /** What no tick means: every value (a filter) or none (a pick list). */
      readonly emptyMeans: SelectorEmptyMeans
      readonly maxItems?: number
      /**
       * Offer "Select all": a button in the header ticks every visible row (a search narrows it),
       * and each titled group gets its own Select all / Clear. Without `maxItems` only.
       */
      readonly selectAll?: boolean
    })
  | (SelectorBaseProps & {
      readonly kind: 'menu'
      readonly onAction: (value: string) => void
    })

const FLAT_SECTION_ID = 'options'

function selectedOf(props: SelectorProps): readonly string[] {
  if (props.kind === 'multi') return props.value
  if (props.kind === 'single') return props.value === null ? [] : [props.value]
  return []
}

function sectionsOf(props: SelectorProps, selected: readonly string[]): readonly SelectorSection[] {
  if (props.groups !== undefined) {
    return props.groups.map((group) => ({ id: group.id, title: group.title, options: group.options, selected }))
  }
  return [{ id: FLAT_SECTION_ID, options: props.options ?? [], selected }]
}

export function Selector(props: SelectorProps): React.JSX.Element | null {
  const {
    label,
    state = 'ready',
    trigger = 'chip',
    disabled = false,
    align,
    minWidth,
    estimatedHeight,
    testID,
  } = props
  const { t } = useTranslation()
  const controller = useSelector()
  const sharedLabels = useSelectorLabels()
  const labels: SelectorLabels = props.labelOverrides === undefined ? sharedLabels : { ...sharedLabels, ...props.labelOverrides }
  const presentation = useSelectorPresentation()
  const chipRef = useRef<ViewInstance>(null)
  const [measured, setMeasured] = useState<AnchorRect | null>(null)

  // A caller-controlled selector (`trigger="none"`) drives the same controller,
  // so closing forgets the query whoever closed it.
  const { open: controlledOpen } = props
  const { open, openSelector, closeSelector } = controller
  useEffect(() => {
    if (controlledOpen === undefined || controlledOpen === open) return
    if (controlledOpen) openSelector()
    else closeSelector()
  }, [controlledOpen, open, openSelector, closeSelector])

  const selected = selectedOf(props)
  const sections = sectionsOf(props, selected)
  const [toggles, setToggles] = useState<ReadonlyMap<string, boolean>>(new Map())
  const optionCount = countSelectorOptions(sections)
  if (trigger === 'chip' && !selectorTriggerShown(state, optionCount, selected.length)) return null

  const setOpen = (next: boolean): void => {
    if (next) openSelector()
    else closeSelector()
    props.onOpenChange?.(next)
  }
  const openFromChip = (): void => {
    chipRef.current?.measureInWindow((x, y, width, height) => {
      setMeasured({ x, y, width, height })
      setOpen(true)
    })
  }

  const pick = (_sectionId: string, value: string): void => {
    if (props.kind === 'multi') props.onChange(toggleSelectorValue(props.value, value, props.maxItems))
    else if (props.kind === 'single') props.onChange(value)
    else props.onAction(value)
    if (selectorClosesOnPick(props.kind)) setOpen(false)
  }

  const selectAllShown = props.kind === 'multi' && props.selectAll === true && props.maxItems === undefined
  const visibleSections = visibleSelectorSections(sections, controller.query)
  const selectAllRows = (): void => {
    if (props.kind === 'multi') props.onChange(selectAllSelectorValues(props.value, visibleSections))
  }
  const selectSection = (sectionId: string, next: 'all' | 'none'): void => {
    if (props.kind !== 'multi') return
    const section = visibleSections.filter((s) => s.id === sectionId)
    props.onChange(
      next === 'all' ? selectAllSelectorValues(props.value, section) : clearSelectorSectionValues(props.value, section),
    )
  }

  const action = props.kind === 'multi' ? selectorHeaderAction(props.emptyMeans, props.value.length) : null
  const clear = (): void => {
    if (props.kind === 'multi') props.onChange([])
  }
  const actionChip =
    action === null ? null : action.kind === 'all' ? (
      <FilterChip label={labels.all} active={action.pressed} onPress={clear} />
    ) : (
      <FilterChip label={labels.clear} active={false} onPress={clear} />
    )
  const headerAction =
    actionChip === null && !selectAllShown ? undefined : (
      <View style={styles.headerActions}>
        {selectAllShown ? (
          <FilterChip label={t('v2.selector.selectAll')} active={false} onPress={selectAllRows} />
        ) : null}
        {actionChip}
      </View>
    )
  const searchRunning = props.searching === true || controller.query.trim() !== ''
  const collapsed: ReadonlySet<string> | undefined = props.collapsible === true && sections.filter((s) => s.title !== undefined).length > 1
    ? new Set(sections.filter((section) => section.title !== undefined && !selectorSectionExpanded(section, toggles, searchRunning)).map((section) => section.id))
    : undefined
  const toggleSection = (sectionId: string, expanded: boolean): void =>
    setToggles((current) => new Map([...current, [sectionId, expanded]]))
  const virtualised = state === 'ready' && selectorVirtualised(sections, props.virtualise)

  const searchShown = state === 'ready' && selectorSearchShown(sections, props.searchable)
  const chipValue =
    props.triggerValue ??
    (props.kind === 'single'
      ? sections.flatMap((s) => flattenSelectorOptions(s.options)).find((e) => e.option.value === props.value)?.option.label
      : undefined)

  return (
    <>
      {trigger === 'chip' ? (
        <View testID={testID}>
          <FilterChip
            anchorRef={chipRef}
            label={label}
            {...(chipValue !== undefined
              ? { value: chipValue }
              : props.kind === 'multi'
                ? { count: props.value.length }
                : {})}
            {...(props.triggerIcon !== undefined ? { icon: props.triggerIcon } : {})}
            menu
            active={props.active ?? (props.kind !== 'menu' && selected.length > 0)}
            disabled={disabled}
            onPress={openFromChip}
          />
        </View>
      ) : null}
      <SelectorSurface
        label={label}
        visible={open}
        onClose={() => setOpen(false)}
        presentation={presentation}
        anchor={trigger === 'chip' ? measured : (props.anchor ?? null)}
        {...(align !== undefined ? { align } : {})}
        {...(minWidth !== undefined ? { minWidth } : {})}
        {...(estimatedHeight !== undefined ? { estimatedHeight } : {})}
        {...(searchShown
          ? {
              search: {
                value: controller.query,
                onChange: controller.setQuery,
                placeholder: labels.searchPlaceholder,
                // A popover in a browser has a keyboard waiting; a sheet, or a
                // touch tablet, would only lose half its list to one.
                autoFocus: presentation === 'popover' && Platform.OS === 'web',
              },
            }
          : {})}
        {...(headerAction !== undefined ? { headerAction } : {})}
        {...(props.kind === 'multi' ? { doneLabel: labels.done } : {})}
        scroll={!virtualised}
        {...(props.toolbar !== undefined ? { toolbar: props.toolbar } : {})}
        {...(props.footer !== undefined ? { footer: props.footer } : {})}
        {...(testID !== undefined ? { testID: `${testID}-surface` } : {})}
      >
        <SelectorList
          kind={props.kind}
          label={label}
          sections={sections}
          query={controller.query}
          presentation={presentation}
          state={state}
          {...(props.onRetry !== undefined ? { onRetry: props.onRetry } : {})}
          labels={labels}
          onPick={pick}
          virtualised={virtualised}
          {...(collapsed !== undefined ? { collapsed, onToggleSection: toggleSection } : {})}
          {...(selectAllShown ? { onSelectSection: selectSection } : {})}
          {...(props.renderOptionIcon !== undefined ? { renderIcon: props.renderOptionIcon } : {})}
          {...(props.emptyMessage !== undefined ? { emptyMessage: props.emptyMessage } : {})}
          {...(testID !== undefined ? { testID } : {})}
        />
      </SelectorSurface>
    </>
  )
}

const styles = StyleSheet.create({
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
})
