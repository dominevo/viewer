/**
 * TimeGrid — hours down the side, one or more day columns across, timed blocks placed on them, an all-day
 * strip on top and a "now" line. The Calendar's week and day views are this; it knows nothing of events:
 * the caller hands it blocks already laid out (lane and lane count for overlapping ones) and the colour of
 * each. Blocks are tinted from their colour token over the page, with an accent edge on the left.
 */
import React, { useEffect, useRef } from 'react'
import { Pressable, ScrollView, type ScrollViewInstance, StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY, withAlpha } from '../../theme/tokens.js'
import { blockBox, initialScrollMinutes, laneBox, MINUTES_PER_HOUR } from './time-grid-model.js'

export interface TimeGridBlock {
  readonly id: string
  readonly startMin: number
  readonly endMin: number
  /** Lane among overlapping blocks, and how many lanes share the width. */
  readonly column: number
  readonly columns: number
  readonly title: string
  /** A second line when the block is tall enough ("08:00 - 09:00 · Home"). */
  readonly detail?: string
  /** A theme colour the caller resolved. */
  readonly color: string
}

export interface TimeGridStripItem {
  readonly id: string
  readonly title: string
  readonly detail?: string
  readonly color: string
}

export interface TimeGridColumn {
  readonly key: string
  readonly blocks: readonly TimeGridBlock[]
  /** All-day items of this column, drawn above the hours. */
  readonly strip: readonly TimeGridStripItem[]
}

export interface TimeGridProps {
  readonly columns: readonly TimeGridColumn[]
  /** "08:00": the label of an hour of the day, in the app's clock. */
  readonly hourLabel: (hour: number) => string
  readonly allDayLabel: string
  /** Minutes into the day on the column that is today, to draw the now line there. */
  readonly now?: { readonly column: number; readonly minutes: number }
  readonly onBlockPress: (id: string) => void
  /** Hours' height in points. */
  readonly hourHeight?: number
  /** Where an empty grid opens, in minutes into the day. */
  readonly fallbackMinutes?: number
  /** Shown over the hours when no column has anything. */
  readonly empty?: React.ReactNode
  readonly testID?: string
}

/** Width of the hour labels; a header above the grid keeps its columns aligned by starting after this. */
export const TIME_GRID_GUTTER = 48
export const TIME_GRID_HOUR_HEIGHT = 40
const NOW_DOT = 8
/** Room above midnight's line so the label centred on a line (and the first one after a scroll) is never cut. */
const TOP_INSET = SPACING.md
/** A block shorter than this draws its title only. */
const DETAIL_MIN_HEIGHT = 44

export function TimeGrid({
  columns,
  hourLabel,
  allDayLabel,
  now,
  onBlockPress,
  hourHeight = TIME_GRID_HOUR_HEIGHT,
  fallbackMinutes = 8 * MINUTES_PER_HOUR,
  empty,
  testID,
}: TimeGridProps): React.JSX.Element {
  const { colors } = useTheme()
  const scrollRef = useRef<ScrollViewInstance>(null)
  const starts = columns.flatMap((c) => c.blocks.map((b) => b.startMin))
  const openAt = initialScrollMinutes(starts, now !== undefined ? now.minutes : fallbackMinutes)
  const hasStrip = columns.some((c) => c.strip.length > 0)
  const bodyHeight = 24 * hourHeight

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: (openAt / MINUTES_PER_HOUR) * hourHeight, animated: false })
  }, [openAt, hourHeight, columns.length])

  return (
    <View style={styles.root} testID={testID}>
      {hasStrip ? (
        <View style={[styles.strip, { borderBottomColor: colors.border }]}>
          <Text style={[styles.allDay, { color: colors.foregroundSubtle, width: TIME_GRID_GUTTER }]}>{allDayLabel}</Text>
          {columns.map((column) => (
            <View key={column.key} style={styles.stripColumn}>
              {column.strip.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={item.detail === undefined ? item.title : `${item.title}, ${item.detail}`}
                  onPress={() => onBlockPress(item.id)}
                  style={[styles.stripItem, { backgroundColor: withAlpha(item.color, 0.28), borderLeftColor: item.color }]}
                >
                  <Text numberOfLines={1} style={[styles.stripText, { color: colors.foreground }]}>
                    {item.title}
                    {item.detail !== undefined ? <Text style={{ color: colors.foregroundMuted }}>{` · ${item.detail}`}</Text> : null}
                  </Text>
                </Pressable>
              ))}
            </View>
          ))}
        </View>
      ) : null}
      <ScrollView ref={scrollRef} style={styles.scroll} contentContainerStyle={{ height: bodyHeight + TOP_INSET }} showsVerticalScrollIndicator={false}>
        <View style={[styles.body, { paddingTop: TOP_INSET }]}>
          <View style={{ width: TIME_GRID_GUTTER, height: bodyHeight }}>
            {Array.from({ length: 24 }, (_, hour) => (
              <Text key={hour} style={[styles.hour, TABULAR, { top: hour * hourHeight - 6, color: colors.foregroundSubtle }]}>
                {hour === 0 ? '' : hourLabel(hour)}
              </Text>
            ))}
          </View>
          {columns.map((column, index) => (
            <View key={column.key} style={[styles.column, { borderLeftColor: colors.border, height: bodyHeight }]}>
              {Array.from({ length: 24 }, (_, hour) => (
                <View key={hour} style={[styles.line, { top: hour * hourHeight, borderTopColor: colors.borderSubtle }]} />
              ))}
              {column.blocks.map((block) => {
                const box = blockBox(block.startMin, block.endMin, hourHeight)
                const lane = laneBox(block.column, block.columns)
                return (
                  <Pressable
                    key={block.id}
                    accessibilityRole="button"
                    accessibilityLabel={block.detail === undefined ? block.title : `${block.title}, ${block.detail}`}
                    onPress={() => onBlockPress(block.id)}
                    style={[
                      styles.block,
                      { top: box.top, height: box.height, left: `${lane.left * 100}%`, width: `${lane.width * 100}%`, backgroundColor: withAlpha(block.color, 0.28), borderLeftColor: block.color },
                    ]}
                  >
                    <Text numberOfLines={2} style={[styles.blockTitle, { color: colors.foreground }]}>
                      {block.title}
                    </Text>
                    {block.detail !== undefined && box.height >= DETAIL_MIN_HEIGHT && columns.length === 1 ? (
                      <Text numberOfLines={1} style={[styles.blockDetail, { color: colors.foregroundMuted }]}>
                        {block.detail}
                      </Text>
                    ) : null}
                  </Pressable>
                )
              })}
              {now !== undefined && now.column === index ? (
                <View pointerEvents="none" style={[styles.now, { top: (now.minutes / MINUTES_PER_HOUR) * hourHeight, backgroundColor: colors.danger }]}>
                  <View style={[styles.nowDot, { backgroundColor: colors.danger }]} />
                </View>
              ) : null}
            </View>
          ))}
        </View>
        {empty !== undefined ? <View style={styles.empty}>{empty}</View> : null}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { flex: 1 },
  strip: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: SPACING.sm },
  allDay: { fontSize: TYPOGRAPHY.size.xs, paddingTop: SPACING.sm, paddingLeft: SPACING.md },
  stripColumn: { flex: 1, gap: SPACING.xs, paddingHorizontal: SPACING.xs },
  stripItem: { borderLeftWidth: 3, borderRadius: RADIUS.sm, paddingVertical: SPACING.xs, paddingHorizontal: SPACING.md },
  stripText: { fontSize: TYPOGRAPHY.size.xs, fontWeight: TYPOGRAPHY.weight.medium },
  body: { flexDirection: 'row' },
  hour: { position: 'absolute', right: SPACING.md, fontSize: TYPOGRAPHY.size.xs },
  column: { flex: 1, borderLeftWidth: StyleSheet.hairlineWidth },
  line: { position: 'absolute', left: 0, right: 0, borderTopWidth: StyleSheet.hairlineWidth },
  block: { position: 'absolute', borderLeftWidth: 3, borderRadius: RADIUS.sm, paddingHorizontal: SPACING.sm, paddingVertical: SPACING.xs, overflow: 'hidden' },
  blockTitle: { fontSize: TYPOGRAPHY.size.xs, fontWeight: TYPOGRAPHY.weight.bold },
  blockDetail: { fontSize: TYPOGRAPHY.size.xs },
  now: { position: 'absolute', left: 0, right: 0, height: 1 },
  nowDot: { position: 'absolute', left: -NOW_DOT / 2, top: -NOW_DOT / 2 + 0.5, width: NOW_DOT, height: NOW_DOT, borderRadius: NOW_DOT / 2 },
  empty: { position: 'absolute', left: TIME_GRID_GUTTER, right: 0, top: TOP_INSET },
})
