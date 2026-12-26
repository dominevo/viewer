/**
 * LibraryFilterBar — THE filter bar of every Library page (Events, Media,
 * People, Plates, Retrain). The pages stay separate; only how they filter is
 * one thing. Layout agreed with the operator on 2026-10-21 (second pass, the
 * same day — a header in ONE row under the scope bar):
 *
 *   [📅 date ▾] [Cameras 3 ▾] [Classes ▾] [Reset ✕] [actions…] →|  (eye) (⋯)
 *   200 faces                                                   ← summary
 *
 * The chips scroll, and fade into the page at an edge that hides more of them;
 * the right end does not scroll. It holds the page's tools (icons
 * that open their menu — the review pages' eye holds the order) and its `⋯` menu
 * (`HeaderOverflowMenu`). The page's ONE primary action ("+") is NOT in this row (planning#915
 * S5c): the page declares it into the shell's top bar (`useShellHeader`). A plain press needs
 * nothing from this bar; a primary that opens a menu passes `primary` with
 * its `inShell` handshake, and the bar opens that menu anchored to the bar button. The pages used to spend three rows on this (a header with
 * ⋯ + the labelled action, a lone sort row, the chips) before the first tile.
 *
 * Each page passes a DECLARATIVE list of facets and keeps its filter state
 * where it already lives; the bar only draws it. Every facet is a
 * {@link FilterChip} in its `glass` look (as tall as the group at the right end,
 * the same glass, an active one lit like a segment of it) stating its own count, and every chip opens the SAME
 * selector (`./selector`, planning#1093): a {@link SelectorSurface} holding
 * one or more {@link SelectorList} sections (searchable when the list is
 * long), or — for the one facet that is a tree (Events' kinds) — the page's
 * own body. A filter, a tool (the eye) and an action open by the shared
 * presentation rule: a sheet on a compact window, a card on the control
 * otherwise. The `⋯` follows it too (`RowsMenu`).
 *
 * The date chip (`date`) is the timeline's date control without the time
 * (operator, 2026-10-23): a calendar chip that opens the kit's
 * {@link DateTimePickerSheet} (`mode="date"`); its one button applies and closes.
 * On Events and Media it is navigation (the day the feed starts from) and
 * never counts towards Reset; on People and Plates it is a filter with an
 * "All dates" answer, and Reset clears it.
 *
 * Reset appears only when something is narrowed, and sits AFTER the facets so
 * its arrival never moves a chip the operator is reaching for. A search typed
 * inside a selector is forgotten when it closes, so there is none to clear.
 *
 * A page's secondary TOOLS (Events' Display and Share, the review pages' eye
 * with their sort and tile details) are icon buttons at the right end — never
 * chips among the filters, where they read as one more facet. An order lives
 * in such a tool and is never part of Reset: an order is not a filter. An
 * action — a tool or the primary — may open a menu of its own through the
 * same idiom.
 */
import type { ViewInstance } from 'react-native'
import React, { memo, useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Platform, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useSelector } from '@dominevo/ui-library/headless'
import { useTranslation } from 'react-i18next'
import { Calendar, X, type LucideIcon } from '../../lib/icons.js'
import { SCREEN_GUTTER, SPACING, TYPOGRAPHY, withAlpha } from '../../theme/tokens.js'
import { useTheme } from '../../theme/theme-provider.js'
import type { HeaderAction } from '../ScreenHeader.js'
import { GlassActionBar } from './GlassActionBar.js'
import { useHeaderOverflowMenu, type OverflowMenuItem } from './HeaderOverflowMenu.js'
import type { AnchorRect } from './dropdown-placement.js'
import { DateTimePickerSheet } from './DateTimePicker.js'
import { libraryDateLabel } from '../../lib/friendly-date.js'
import { startOfLocalDay } from '../../lib/local-day.js'
import { useDateLocale } from '../../lib/date-locale.js'
import { FilterChip, type FilterChipIcon } from './FilterChip.js'
import {
  SelectorList,
  SelectorSurface,
  selectorSearchShown,
  useSelectorLabels,
  useSelectorPresentation,
  type SelectorSection,
} from './selector/index.js'

/** One pickable answer. */
export interface LibraryFilterOption {
  readonly key: string
  readonly label: string
}

/** One checkbox list inside a facet's menu. */
export interface LibraryFilterSection {
  readonly title: string
  readonly options: readonly LibraryFilterOption[]
  readonly selected: readonly string[]
  /** The page decides what a tap means (multi, or single-pick). */
  readonly onToggle: (key: string) => void
  /**
   * Always offer the search box, with this placeholder (cameras). Absent ⇒ the
   * box appears by the shared threshold, once the menu's lists are long.
   */
  readonly searchPlaceholder?: string
  /** Close the menu after a pick — a DESTINATION list, not a selection. */
  readonly closeOnPick?: boolean
  /** A line above the list saying what a pick does. */
  readonly hint?: string
}

/** What a chip opens: lists in the shared idiom, or the page's own body. */
interface LibraryMenuContent {
  readonly sections?: readonly LibraryFilterSection[]
  /** A body the lists cannot express (Events' kind tree); `close` dismisses. */
  readonly render?: (close: () => void) => ReactNode
  readonly menuWidth?: number
  readonly estimatedHeight?: number
}

/** One facet: a chip with its count, and its menu. */
export interface LibraryFilterDef extends LibraryMenuContent {
  readonly id: string
  readonly label: string
  readonly icon?: FilterChipIcon
  /** How many answers are picked; written on the chip when > 0. */
  readonly count: number
  /**
   * Whether this facet narrows the page AWAY FROM ITS DEFAULT — highlights the
   * chip and offers Reset. Absent ⇒ `count > 0`. A facet whose default is
   * itself a selection (the review pages' Suggested + Unassigned) states its
   * count but is not "active" until the operator moves it.
   */
  readonly active?: boolean
  readonly testID?: string
}

/** A chip that DOES something rather than narrowing (New export, Share). */
export interface LibraryActionDef extends LibraryMenuContent {
  readonly id: string
  readonly label: string
  readonly icon?: FilterChipIcon
  /** Plain action; absent ⇒ the chip opens its menu. */
  readonly onPress?: () => void
  readonly testID?: string
}

/** A secondary tool: an icon button at the row's right end (Display, Share, the eye). */
export interface LibraryToolDef extends LibraryMenuContent {
  readonly id: string
  readonly icon: LucideIcon
  /** The accessible name (the button has no visible label). */
  readonly label: string
  /** Plain action; absent ⇒ the button opens its menu. */
  readonly onPress?: () => void
  readonly testID?: string
}

/** The page's ONE primary action: its menu content (the button lives in the shell's top bar). */
export interface LibraryPrimaryDef extends Omit<LibraryActionDef, 'icon'> {
  readonly icon?: LucideIcon
}

/**
 * The page's date: a chip with the picked day that opens the kit's
 * `DateTimePicker` (the timeline's "go to", without the time).
 */
export interface LibraryDateDef {
  /** The picked day (a local midnight), or `null` for every day (`allowAll`). */
  readonly dayMs: number | null
  /** Wall-clock now, pinned by the page: "Today", and no future day. */
  readonly nowMs: number
  /** A pick — a local midnight, or `null` for "All dates". */
  readonly onPick: (dayMs: number | null) => void
  /**
   * The page can show every day (People, Plates): the menu offers "All dates",
   * and a picked day is a NARROWING (highlighted, cleared by Reset). Absent ⇒
   * the date is navigation (Events, Media): always a day, never in Reset.
   */
  readonly allowAll?: boolean
  readonly testID?: string
}

/**
 * The handshake for a primary whose button is in the shell's top bar (planning#915 S5c) but whose
 * menu (a destination list, as New export's camera picker) this bar owns: the page declares the
 * button there and hands the bar its anchor and an opener.
 */
export interface LibraryPrimaryInShell {
  /** The bar button's box: a ref on the declared action (`ShellActionDecl.anchorRef`). */
  readonly anchorRef: React.RefObject<ViewInstance | null>
  /** Filled by the bar with a function that opens the primary's menu; the page calls it on press. */
  readonly openRef: React.MutableRefObject<(() => void) | null>
}

export interface LibraryFilterBarProps {
  /** The date chip, first in the row. */
  readonly date?: LibraryDateDef
  readonly filters: readonly LibraryFilterDef[]
  /** The page narrows by something this bar does not draw (a search box of its own): Reset shows. */
  readonly narrowedElsewhere?: boolean
  readonly actions?: readonly LibraryActionDef[]
  /** Secondary tools as icon buttons at the right end. */
  readonly tools?: readonly LibraryToolDef[]
  /** The menu of the page's ONE primary action; its button is in the shell's top bar (`inShell`). */
  readonly primary?: LibraryPrimaryDef & { readonly inShell: LibraryPrimaryInShell }
  /** The page's `⋯` menu items, at the right end (absent / empty ⇒ no `⋯`). */
  readonly more?: readonly OverflowMenuItem[]
  readonly moreTestID?: string
  /** The small line under the row ("200 faces"). A blank keeps its height. */
  readonly summary?: string
  readonly summaryTestID?: string
  /** Clear every facet. */
  readonly onReset: () => void
  readonly testID?: string
}

type OpenMenu = { readonly kind: 'filter' | 'action'; readonly id: string }

/** A Library page may hold a day further back than the camera page's year. */
const DATE_MONTHS_BACK = 36

/** Blank after the last chip: with only this left to scroll, nothing is hidden. */
const CHIPS_END_PADDING = SPACING.md

/** The edges of the chip row that hide a chip. */
interface HiddenChips {
  readonly start: boolean
  readonly end: boolean
}

interface HiddenChipsState {
  readonly hidden: HiddenChips
  readonly onLayout: (event: LayoutChangeEvent) => void
  readonly onContentSizeChange: (width: number) => void
  readonly onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void
  readonly scrollEventThrottle: number
}

/** The scroller's handlers and what it hides; draws again only when an edge changes. */
function useHiddenChips(): HiddenChipsState {
  const box = useRef({ offset: 0, viewport: 0, content: 0 })
  const [hidden, setHidden] = useState<HiddenChips>({ start: false, end: false })
  const measure = useCallback((part: Partial<typeof box.current>): void => {
    box.current = { ...box.current, ...part }
    const { offset, viewport, content } = box.current
    // Scroll positions are fractional: under a point is nothing.
    const next = { start: offset > 1, end: content - CHIPS_END_PADDING - offset - viewport > 1 }
    setHidden((prev) => (prev.start === next.start && prev.end === next.end ? prev : next))
  }, [])
  const onLayout = useCallback((event: LayoutChangeEvent): void => measure({ viewport: event.nativeEvent.layout.width }), [measure])
  const onContentSizeChange = useCallback((width: number): void => measure({ content: width }), [measure])
  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>): void => measure({ offset: event.nativeEvent.contentOffset.x }),
    [measure],
  )
  return { hidden, onLayout, onContentSizeChange, onScroll, scrollEventThrottle: 16 }
}

/** The chip row dissolving into the page at one edge, in place of a flat cut. */
function ChipsFade({ side }: { readonly side: keyof HiddenChips }): React.JSX.Element {
  const { colors } = useTheme()
  const clear = withAlpha(colors.background, 0)
  return (
    <View testID={`chips-fade-${side}`} pointerEvents="none" style={[styles.fade, side === 'start' ? styles.fadeStart : styles.fadeEnd]}>
      <LinearGradient
        colors={side === 'start' ? [colors.background, clear] : [clear, colors.background]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  )
}

export const LibraryFilterBar = memo(function LibraryFilterBar({
  date,
  filters,
  narrowedElsewhere = false,
  actions = [],
  tools = [],
  primary,
  more = [],
  moreTestID,
  summary,
  summaryTestID,
  onReset,
  testID,
}: LibraryFilterBarProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const overflow = useHeaderOverflowMenu(more, moreTestID)
  const { hidden, ...chipsBox } = useHiddenChips()
  const anchors = useRef(new Map<string, React.RefObject<ViewInstance | null>>())
  const [open, setOpen] = useState<OpenMenu | null>(null)
  const [anchor, setAnchor] = useState<AnchorRect | null>(null)
  // The open menu's search text: the shared controller forgets it on close.
  const selector = useSelector()
  const labels = useSelectorLabels()
  const presentation = useSelectorPresentation()
  const [dateOpen, setDateOpen] = useState(false)
  const dateLocale = useDateLocale()

  const refFor = (key: string): React.RefObject<ViewInstance | null> => {
    const found = anchors.current.get(key)
    if (found !== undefined) return found
    const created = React.createRef<ViewInstance>()
    anchors.current.set(key, created)
    return created
  }

  const openMenu = (menu: OpenMenu): void => {
    const inShell = primary !== undefined && menu.kind === 'action' && menu.id === primary.id
    ;(inShell ? primary.inShell.anchorRef : refFor(`${menu.kind}:${menu.id}`)).current?.measureInWindow((x, y, width, height) => {
      setAnchor({ x, y, width, height })
      setOpen(menu)
      selector.openSelector()
    })
  }
  const { closeSelector } = selector
  const close = useCallback(() => {
    setOpen(null)
    closeSelector()
  }, [closeSelector])
  // The shell's button asks this bar to open the primary's menu.
  useLayoutEffect(() => {
    if (primary === undefined) return undefined
    const { openRef } = primary.inShell
    openRef.current = () => openMenu({ kind: 'action', id: primary.id })
    return () => {
      openRef.current = null
    }
  })

  const isActive = (f: LibraryFilterDef): boolean => f.active ?? f.count > 0
  const dateNarrows = date !== undefined && date.allowAll === true && date.dayMs !== null
  const narrowed = filters.some(isActive) || dateNarrows || narrowedElsewhere

  const pickDate = (epochMs: number | null): void => {
    setDateOpen(false)
    date?.onPick(epochMs === null ? null : startOfLocalDay(epochMs))
  }

  const content: LibraryMenuContent | undefined =
    open === null
      ? undefined
      : open.kind === 'filter'
        ? filters.find((f) => f.id === open.id)
        : [...actions, ...tools, ...(primary !== undefined ? [primary] : [])].find((a) => a.id === open.id)
  const menuKey = open === null ? '' : `${open.kind}:${open.id}`
  const menuLabel =
    open === null
      ? ''
      : ([...filters, ...actions, ...tools, ...(primary !== undefined ? [primary] : [])].find((m) => m.id === open.id)
          ?.label ?? '')
  const lists = content?.render === undefined ? (content?.sections ?? []) : []
  const sections: readonly SelectorSection[] = lists.map((section, i) => ({
    id: `${menuKey}:${String(i)}`,
    title: section.title,
    ...(section.hint !== undefined ? { hint: section.hint } : {}),
    options: section.options.map((o) => ({ value: o.key, label: o.label })),
    selected: section.selected,
  }))
  const searchPlaceholder = lists.find((section) => section.searchPlaceholder !== undefined)?.searchPlaceholder
  const searchShown = selectorSearchShown(sections, searchPlaceholder !== undefined ? true : 'auto')
  // A menu of destination lists closes on its pick; anything else stays open
  // while the operator ticks, and its sheet says Done.
  const staysOpen = !(lists.length > 0 && lists.every((section) => section.closeOnPick === true))
  const pick = (sectionId: string, key: string): void => {
    const section = lists[sections.findIndex((candidate) => candidate.id === sectionId)]
    if (section === undefined) return
    if (section.closeOnPick === true) close()
    section.onToggle(key)
  }

  // The right end: the tools, then `⋯`.
  const endActions: HeaderAction[] = []
  for (const tool of tools) {
    endActions.push({
      id: tool.id,
      icon: tool.icon,
      label: tool.label,
      anchorRef: refFor(`action:${tool.id}`),
      active: open?.kind === 'action' && open.id === tool.id,
      onPress: tool.onPress ?? (() => openMenu({ kind: 'action', id: tool.id })),
      testID: tool.testID,
    })
  }
  if (more.length > 0) endActions.push(overflow.action)

  return (
    <View style={styles.wrap} testID={testID}>
      <View style={styles.row}>
        <View style={styles.chipScroll}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.scroller}
            {...chipsBox}
            contentContainerStyle={styles.chips}
            keyboardShouldPersistTaps="handled"
          >
            {date !== undefined ? (
              <View testID={date.testID}>
                <FilterChip
                  look="glass"
                  anchorRef={refFor('date:date')}
                  label={libraryDateLabel(date.dayMs, date.nowMs, dateLocale, {
                    today: t('v2.calendar.today'),
                    yesterday: t('v2.calendar.yesterday'),
                    allDates: t('v2.library.allDates'),
                  })}
                  icon={Calendar}
                  menu
                  active={dateNarrows}
                  onPress={() => setDateOpen(true)}
                />
              </View>
            ) : null}
            {filters.map((f) => (
              <View key={f.id} testID={f.testID}>
                <FilterChip
                  look="glass"
                  anchorRef={refFor(`filter:${f.id}`)}
                  label={f.label}
                  icon={f.icon}
                  count={f.count}
                  menu
                  active={isActive(f)}
                  onPress={() => openMenu({ kind: 'filter', id: f.id })}
                />
              </View>
            ))}
            {narrowed ? (
              <FilterChip look="glass" label={t('common.reset')} icon={X} active={false} onPress={onReset} />
            ) : null}
            {actions.map((a) => (
              <View key={a.id} testID={a.testID}>
                <FilterChip
                  look="glass"
                  anchorRef={refFor(`action:${a.id}`)}
                  label={a.label}
                  icon={a.icon}
                  menu={a.onPress === undefined}
                  active={false}
                  onPress={a.onPress ?? (() => openMenu({ kind: 'action', id: a.id }))}
                />
              </View>
            ))}
          </ScrollView>
          {hidden.start ? <ChipsFade side="start" /> : null}
          {hidden.end ? <ChipsFade side="end" /> : null}
        </View>
        {endActions.length > 0 ? <GlassActionBar items={endActions} segment="dense" flush /> : null}
      </View>

      {summary !== undefined ? (
        <Text style={[styles.summary, { color: colors.foregroundMuted }]} numberOfLines={1} testID={summaryTestID}>
          {summary}
        </Text>
      ) : null}

      {date !== undefined && dateOpen ? (
        <DateTimePickerSheet
          visible
          title={t('v2.calendar.pickerTitle')}
          onClose={() => setDateOpen(false)}
          mode="date"
          dayMs={date.dayMs}
          referenceMs={date.nowMs}
          nowMs={date.nowMs}
          footageDays={null}
          monthsBack={DATE_MONTHS_BACK}
          {...(date.allowAll === true ? { allDates: { label: t('v2.library.allDates') } } : {})}
          onCommit={pickDate}
          testID="library-date-picker"
        />
      ) : null}

      <SelectorSurface
        label={menuLabel}
        visible={content !== undefined}
        onClose={close}
        presentation={presentation}
        anchor={anchor}
        align={tools.some((tool) => tool.id === open?.id) || primary?.id === open?.id ? 'end' : 'start'}
        minWidth={content?.menuWidth ?? 280}
        estimatedHeight={content?.estimatedHeight ?? 420}
        {...(searchShown
          ? {
              search: {
                value: selector.query,
                onChange: selector.setQuery,
                placeholder: searchPlaceholder ?? labels.searchPlaceholder,
                autoFocus: presentation === 'popover' && Platform.OS === 'web',
              },
            }
          : {})}
        {...(staysOpen ? { doneLabel: labels.done } : {})}
      >
        {content?.render !== undefined ? (
          content.render(close)
        ) : (
          <SelectorList
            kind="multi"
            label={menuLabel}
            sections={sections}
            query={selector.query}
            presentation={presentation}
            labels={{ ...labels, all: t('v2.events.all') }}
            onPick={pick}
          />
        )}
      </SelectorSurface>
      {overflow.menu}
    </View>
  )
})

const styles = StyleSheet.create({
  wrap: { gap: SPACING.md, paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  // The blurred glass draws its edge outside the bar's height: room for it, or the scroller cuts the foot of every chip.
  chipScroll: { flex: 1, marginVertical: -SPACING.sm },
  scroller: { flexGrow: 0 },
  fade: { position: 'absolute', top: 0, bottom: 0, width: SPACING['2xl'] },
  fadeStart: { left: 0 },
  fadeEnd: { right: 0 },
  chips: { gap: SPACING.sm, alignItems: 'center', paddingRight: CHIPS_END_PADDING, paddingVertical: SPACING.sm },
  // One fixed line, so the count appearing never moves the grid.
  summary: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular, minHeight: 16, paddingBottom: SPACING.xs },
})
