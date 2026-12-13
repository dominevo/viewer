/**
 * SegmentedTabs — in-screen tabs (not the bottom bar: that is `AppSections`). A few short labels
 * share the width in proportion to their labels; more, or longer, scroll sideways. Each tab may carry a count and be
 * disabled. Covers the scraper's Segmented switch and a mode/filter strip in one component.
 */
import React, { useState } from 'react'
import { Pressable, type LayoutChangeEvent, ScrollView, StyleSheet, Text, View } from 'react-native'
import { hapticTap } from '../../lib/haptics.js'
import { kitIconFor } from '../../plugins/kit-shell.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY } from '../../theme/tokens.js'
import { shouldEmitTab, tabCountText, tabGrow, tabsScrollAt, tabsShowIcons, type TabOption } from './segmented-tabs-model.js'

export interface SegmentedTabsProps<T extends string> {
  readonly options: readonly TabOption<T>[]
  readonly value: T
  readonly onChange: (id: T) => void
  /** Force scrolling on or off; default decided by the number and length of the labels. */
  readonly scrollable?: boolean
  readonly testID?: string
}

export function SegmentedTabs<T extends string>({ options, value, onChange, scrollable, testID }: SegmentedTabsProps<T>): React.JSX.Element {
  const { colors } = useTheme()
  const [width, setWidth] = useState<number | null>(null)
  const scroll = tabsScrollAt(options, width, scrollable)
  const icons = tabsShowIcons(options, width, scroll)
  const onLayout = (e: LayoutChangeEvent): void => setWidth(Math.round(e.nativeEvent.layout.width))
  const tabs = options.map((option) => {
    const active = option.id === value
    const disabled = option.disabled === true
    const count = tabCountText(option.count)
    const ink = active ? colors.primaryForeground : disabled ? colors.foregroundDisabled : colors.foregroundMuted
    return (
      <Pressable
        key={option.id}
        testID={testID !== undefined ? `${testID}-${option.id}` : undefined}
        accessibilityRole="tab"
        accessibilityLabel={count !== null ? `${option.label}, ${count}` : option.label}
        accessibilityState={{ selected: active, disabled }}
        disabled={disabled}
        onPress={() => {
          if (!shouldEmitTab(options, value, option.id)) return
          hapticTap()
          onChange(option.id)
        }}
        style={[styles.tab, scroll ? styles.tabScroll : styles.tabShare, scroll ? null : { flexGrow: tabGrow(option, icons) }, { backgroundColor: active ? colors.primary : 'transparent' }]}
      >
        {icons && option.icon !== undefined ? <TabGlyph name={option.icon} color={ink} /> : null}
        <Text numberOfLines={1} style={[styles.label, { color: ink, fontWeight: active ? TYPOGRAPHY.weight.bold : TYPOGRAPHY.weight.regular }]}>
          {option.label}
        </Text>
        {count !== null ? <Text style={[styles.count, TABULAR, { color: ink }]}>{count}</Text> : null}
      </Pressable>
    )
  })
  const track = { backgroundColor: colors.background, borderColor: colors.border }
  if (scroll) {
    return (
      <View accessibilityRole="tablist" onLayout={onLayout} testID={testID} style={[styles.track, styles.trackScroll, track]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
          {tabs}
        </ScrollView>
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

const styles = StyleSheet.create({
  track: { borderRadius: RADIUS.lg, borderWidth: 1, padding: SPACING.xs },
  trackShare: { flexDirection: 'row', gap: SPACING.xs },
  trackScroll: { overflow: 'hidden' },
  scrollContent: { gap: SPACING.xs },
  tab: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.md, paddingVertical: SPACING.md, paddingHorizontal: SPACING.lg, borderRadius: RADIUS.md, minWidth: 0 },
  tabShare: { flexBasis: 0, flexShrink: 1 },
  tabScroll: { flexShrink: 0 },
  label: { fontSize: TYPOGRAPHY.size.md },
  count: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.bold },
})
