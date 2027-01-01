/**
 * SegmentedTabs — in-screen tabs (not the bottom bar: that is `AppSections`). A few short labels
 * share the width equally (proportionally when equal shares would truncate the longest label); every pill has the same height; more, or longer, scroll sideways. Each tab may carry a count and be
 * disabled. Covers the scraper's Segmented switch and a mode/filter strip in one component.
 */
import React, { useEffect, useRef, useState } from 'react'
import { Pressable, type LayoutChangeEvent, ScrollView, type ScrollViewInstance, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { hapticTap } from '../../lib/haptics.js'
import { kitIconFor } from '../../plugins/kit-shell.js'
import { Plus, X } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { CONTROL, RADIUS, SPACING, TABULAR, TYPOGRAPHY } from '../../theme/tokens.js'
import { shouldEmitTab, TAB_DOT_PX, tabCountText, tabGrow, tabsEqualFit, tabsScrollAt, tabsShowIcons, type TabOption } from './segmented-tabs-model.js'

export interface SegmentedTabsProps<T extends string> {
  readonly options: readonly TabOption<T>[]
  readonly value: T
  readonly onChange: (id: T) => void
  /** Force scrolling on or off; default decided by the number and length of the labels. */
  readonly scrollable?: boolean
  /** Host API 9: give every tab a × that calls this with the tab's id (the strip then always scrolls). Closing is the caller's to decide; the active tab stays until the caller changes `value`. */
  readonly onClose?: (id: T) => void
  /** Host API 9: a "+" after the strip, pinned at the right, outside the scroll. */
  readonly onAdd?: () => void
  readonly testID?: string
}

export function SegmentedTabs<T extends string>({ options, value, onChange, scrollable, onClose, onAdd, testID }: SegmentedTabsProps<T>): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const [width, setWidth] = useState<number | null>(null)
  const closable = onClose !== undefined
  const scrollRef = useRef<ScrollViewInstance>(null)
  // A scrolling strip keeps the selected tab in view: a cut or hidden selection hides the control. Every tab's x is
  // recorded, because a tab that becomes selected later does not lay out again.
  const tabX = useRef(new Map<string, number>())
  const reveal = (x: number): void => scrollRef.current?.scrollTo({ x: Math.max(0, x - SPACING.lg), animated: false })
  useEffect(() => {
    const x = tabX.current.get(value)
    if (x !== undefined) reveal(x)
  }, [value])
  const onTabLayout = (id: T) => (e: LayoutChangeEvent): void => {
    const x = Math.round(e.nativeEvent.layout.x)
    tabX.current.set(id, x)
    if (id === value) reveal(x)
  }
  const scroll = tabsScrollAt(options, width, closable ? true : scrollable)
  const icons = tabsShowIcons(options, width, scroll)
  const equal = !scroll && tabsEqualFit(options, width, icons)
  const onLayout = (e: LayoutChangeEvent): void => setWidth(Math.round(e.nativeEvent.layout.width))
  const tabs = options.map((option) => {
    const active = option.id === value
    const disabled = option.disabled === true
    const count = tabCountText(option.count)
    const ink = active ? colors.primaryForeground : disabled ? colors.foregroundDisabled : colors.foregroundMuted
    const spoken = count !== null ? `${option.label}, ${count}` : option.label
    const closeLabel = t('v2.kit.tabs.close', { label: option.label, defaultValue: 'Close {{label}}' })
    const tab = (
      <Pressable
        key={closable ? undefined : option.id}
        testID={testID !== undefined ? `${testID}-${option.id}` : undefined}
        accessibilityRole="tab"
        accessibilityLabel={option.dot === true ? t('v2.kit.tabs.unsaved', { label: spoken }) : spoken}
        accessibilityState={{ selected: active, disabled }}
        disabled={disabled}
        onLayout={closable ? undefined : onTabLayout(option.id)}
        onPress={() => {
          if (!shouldEmitTab(options, value, option.id)) return
          hapticTap()
          onChange(option.id)
        }}
        style={[styles.tab, closable ? styles.tabClosable : null, scroll ? styles.tabScroll : styles.tabShare, scroll ? null : { flexGrow: tabGrow(option, icons, equal) }, { backgroundColor: closable ? 'transparent' : active ? colors.primary : 'transparent' }]}
      >
        {icons && option.icon !== undefined ? <TabGlyph name={option.icon} color={ink} /> : null}
        <Text numberOfLines={1} style={[styles.label, { color: ink, fontWeight: active ? TYPOGRAPHY.weight.bold : TYPOGRAPHY.weight.regular }]}>
          {option.label}
        </Text>
        {option.dot === true ? <View testID={testID !== undefined ? `${testID}-${option.id}-dot` : undefined} style={[styles.dot, { backgroundColor: active ? ink : colors.primary }]} /> : null}
        {count === null ? null : closable ? (
          // A closable tab sits beside its ×: the count is a pill so it never reads as part of the label.
          <View style={[styles.countPill, { backgroundColor: active ? colors.background : colors.surface }]}>
            <Text style={[styles.count, TABULAR, { color: active ? colors.foreground : colors.foregroundMuted }]}>{count}</Text>
          </View>
        ) : (
          <Text style={[styles.count, TABULAR, { color: ink }]}>{count}</Text>
        )}
      </Pressable>
    )
    if (!closable) return tab
    return (
      <View
        key={option.id}
        onLayout={onTabLayout(option.id)}
        style={[styles.closableTab, { backgroundColor: active ? colors.primary : 'transparent' }]}
      >
        {tab}
        <Pressable
          testID={testID !== undefined ? `${testID}-${option.id}-close` : undefined}
          accessibilityRole="button"
          accessibilityLabel={closeLabel}
          hitSlop={SPACING.sm}
          onPress={() => {
            hapticTap()
            onClose(option.id)
          }}
          style={styles.close}
        >
          <X size={TAB_ICON_SIZE} color={ink} />
        </Pressable>
      </View>
    )
  })
  const track = { backgroundColor: colors.background, borderColor: colors.border }
  if (scroll) {
    const strip = (
      <View accessibilityRole="tablist" onLayout={onLayout} testID={testID} style={[styles.track, styles.trackScroll, onAdd !== undefined ? styles.trackWithAdd : null, track]}>
        <ScrollView ref={scrollRef} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
          {tabs}
        </ScrollView>
      </View>
    )
    if (onAdd === undefined) return strip
    return (
      <View style={styles.withAdd}>
        {strip}
        <Pressable
          testID={testID !== undefined ? `${testID}-add` : undefined}
          accessibilityRole="button"
          accessibilityLabel={t('v2.kit.tabs.add', { defaultValue: 'Add tab' })}
          onPress={() => {
            hapticTap()
            onAdd()
          }}
          style={[styles.add, track]}
        >
          <Plus size={TAB_ICON_SIZE} color={colors.foregroundMuted} />
        </Pressable>
      </View>
    )
  }
  return (
    <View accessibilityRole="tablist" onLayout={onLayout} testID={testID} style={[styles.track, styles.trackShare, track]}>
      {tabs}
    </View>
  )
}

function TabGlyph({ name, color }: { readonly name: string; readonly color: string }): React.JSX.Element {
  const Glyph = kitIconFor(name)
  return <Glyph size={TAB_ICON_SIZE} color={color} />
}

const TAB_ICON_SIZE = 16
/** The "+" square matches the strip's height: a tab's padding twice, the label line and the track inset. */
const ADD_SIZE = 44

const styles = StyleSheet.create({
  track: { borderRadius: RADIUS.lg, borderWidth: 1, padding: SPACING.xs },
  trackShare: { flexDirection: 'row', gap: SPACING.xs },
  trackScroll: { overflow: 'hidden' },
  scrollContent: { gap: SPACING.xs },
  withAdd: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  trackWithAdd: { flex: 1, minWidth: 0 },
  add: { alignItems: 'center', justifyContent: 'center', minWidth: ADD_SIZE, minHeight: ADD_SIZE, borderRadius: RADIUS.lg, borderWidth: 1 },
  closableTab: { flexDirection: 'row', alignItems: 'center', flexShrink: 0, borderRadius: RADIUS.md },
  tabClosable: { paddingRight: SPACING.sm },
  close: { alignItems: 'center', justifyContent: 'center', padding: SPACING.md, paddingLeft: SPACING.xs },
  tab: { minHeight: CONTROL.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.md, paddingVertical: SPACING.md, paddingHorizontal: SPACING.lg, borderRadius: RADIUS.md, minWidth: 0 },
  tabShare: { flexBasis: 0, flexShrink: 1 },
  tabScroll: { flexShrink: 0 },
  label: { fontSize: TYPOGRAPHY.size.md },
  dot: { width: TAB_DOT_PX, height: TAB_DOT_PX, borderRadius: RADIUS.pill },
  countPill: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs, borderRadius: RADIUS.pill },
  count: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.bold },
})
