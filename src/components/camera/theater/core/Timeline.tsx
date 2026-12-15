/**
 * Timeline — the core, as a plugin mounts it.
 *
 * Items in, one scroller out: the day strip's vertical time axis with a card
 * per entry (or merged cards, when asked), a Filters button that covers the body
 * with the consumer's own panel, and a window that says which stretch of time
 * the axis spans. Nothing here names a camera: the cards draw what the
 * consumer's renderers return, and a press hands back the consumer's own item.
 *
 * The camera timeline composes the same pieces (`TimelineScroller`,
 * `placeCards`, `TimelineBodyHost`) with its playback machine on top; this is
 * the same axis without one — newest entry at the top, scroll down to go back
 * in time, no cursor.
 */
import React, { useCallback, useMemo, useState } from 'react'
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native'

import { useTheme } from '../../../../theme/theme-provider.js'
import { SPACING } from '../../../../theme/tokens.js'
import { FilterChip } from '../../../ui/FilterChip.js'
import type { ClusterCardThumbArgs } from '../ClusterCard.js'
import { clusterCardHeight } from '../cluster-frame-box.js'
import type { ObjectEvent, PositionedCluster } from '../event-cluster.js'
import { DEFAULT_ZOOM_INDEX, clampZoomIndex } from '../mock-data.js'
import { TimelineScroller } from '../TimelineScroller.js'
import { timelineItemToEvent, type TimelineItem } from '../timeline-item.js'
import { TimelineBodyHost } from './TimelineBodyHost.js'
import { placeCards } from './timeline-placement.js'

/** The stretch of time the axis spans: `toMs` is the top edge, `fromMs` the bottom. */
export interface TimelineWindow {
  readonly fromMs: number
  readonly toMs: number
}

/** What a custom card picture is handed. */
export interface TimelineThumbArgs {
  readonly item: TimelineItem
  readonly width: number
  readonly height: number
}

/** The consumer's Filters panel: drawn over the timeline, closed with the handed callback. */
export interface TimelineFilters {
  /** The chip's own words, already translated by the consumer. */
  readonly label: string
  /** The chip is drawn active (a filter is applied). */
  readonly active: boolean
  readonly render: (close: () => void) => React.ReactNode
}

export interface TimelineProps {
  readonly items: readonly TimelineItem[]
  readonly window: TimelineWindow
  /** `true` folds near neighbours into one card; `false` (default) keeps one card per item. */
  readonly merge?: boolean
  /** The picture in a card; default is the camera's thumbnail from the item's `thumbnail`. */
  readonly renderThumb?: (args: TimelineThumbArgs) => React.JSX.Element
  /** The card's caption; default is the item's caption or kind. */
  readonly captionFor?: (item: TimelineItem) => string
  /** Plain cards: no tilt and a neutral border (the kind colour stays on the caption's dot). Default off. */
  readonly flat?: boolean
  /** A card was pressed; `item` is the one pressed (the anchor of a merged card). */
  readonly onItemPress?: (item: TimelineItem) => void
  readonly filters?: TimelineFilters
  /** Zoom level (index into the camera zoom table); default is the camera's default. */
  readonly zoomIndex?: number
  /** Drawn over the empty axis (loading, empty, failed): the consumer says which. */
  readonly overlay?: React.ReactNode
}

const MIN_CARD_PX = 8
const CARD_WIDTH_FRACTION = 0.7
const GAP_FRACTION = 0.08

export function Timeline({
  items,
  window,
  merge = false,
  renderThumb,
  captionFor,
  flat = false,
  onItemPress,
  filters,
  zoomIndex = DEFAULT_ZOOM_INDEX,
  overlay,
}: TimelineProps): React.JSX.Element {
  const { colors } = useTheme()
  const [box, setBox] = useState({ width: 0, height: 0 })
  const [panelOpen, setPanelOpen] = useState(false)
  const zoom = clampZoomIndex(zoomIndex)

  const onBodyLayout = useCallback((e: LayoutChangeEvent): void => {
    const { width, height } = e.nativeEvent.layout
    setBox((prev) => (prev.width === width && prev.height === height ? prev : { width, height }))
  }, [])

  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const events = useMemo(() => items.map(timelineItemToEvent), [items])

  const cardWidth = box.width > 0 ? Math.round(box.width * CARD_WIDTH_FRACTION) : 0
  // These cards are clips-mode cards (one 16:9 picture plus its caption strip), so the slot is sized for that:
  // the gallery height (162) is shorter than a clips pill from a 266 px card up and clipped its bottom, caption included.
  const sizePx = Math.max(MIN_CARD_PX, clusterCardHeight(cardWidth, true))
  const gapPx = Math.round(sizePx * GAP_FRACTION)

  const clusters = useMemo(
    () => placeCards(events, { merge, topMs: window.toMs, zoomIndex: zoom, sizePx, gapPx }),
    [events, merge, window.toMs, zoom, sizePx, gapPx],
  )

  const handleThumb = useMemo(
    () =>
      renderThumb === undefined
        ? undefined
        : ({ event, width, height }: ClusterCardThumbArgs): React.JSX.Element => {
            const item = byId.get(event.id)
            return item === undefined ? <View style={{ width, height }} /> : renderThumb({ item, width, height })
          },
    [renderThumb, byId],
  )
  const handleCaption = useMemo(
    () =>
      captionFor === undefined
        ? undefined
        : (event: ObjectEvent): string => {
            const item = byId.get(event.id)
            return item === undefined ? '' : captionFor(item)
          },
    [captionFor, byId],
  )
  const handlePress = useCallback(
    (event: ObjectEvent, _cluster: PositionedCluster): void => {
      const item = byId.get(event.id)
      if (item !== undefined) onItemPress?.(item)
    },
    [byId, onItemPress],
  )
  const closePanel = useCallback((): void => setPanelOpen(false), [])
  const noop = useCallback((): void => undefined, [])

  const dayWindow = useMemo(() => ({ from: window.fromMs, to: window.toMs }), [window.fromMs, window.toMs])

  return (
    <View style={styles.root}>
      {filters === undefined ? null : (
        <View style={styles.toolbar}>
          <FilterChip
            label={filters.label}
            active={filters.active || panelOpen}
            onPress={() => setPanelOpen((open) => !open)}
          />
        </View>
      )}
      <TimelineBodyHost
        chromeHidden={false}
        panelOpen={panelOpen}
        panel={
          panelOpen && filters !== undefined ? (
            <View style={[styles.panel, { backgroundColor: colors.background }]}>{filters.render(closePanel)}</View>
          ) : null
        }
      >
        <View style={styles.body} onLayout={onBodyLayout}>
          <TimelineScroller
            topMs={window.toMs}
            zoomIndex={zoom}
            dayWindow={dayWindow}
            clusters={clusters}
            activity={EMPTY_ACTIVITY}
            showMotionLane={false}
            showAudioLane={false}
            cardWidth={cardWidth}
            viewportHeight={box.height}
            indicatorOffsetPx={0}
            isLive
            hideActivity
            enableClusterActions={false}
            onScroll={noop}
            onClusterPress={handlePress}
            renderThumb={handleThumb}
            captionFor={handleCaption}
            flatCards={flat}
          />
          {overlay === undefined ? null : (
            <View style={styles.overlay} pointerEvents="box-none">
              {overlay}
            </View>
          )}
        </View>
      </TimelineBodyHost>
    </View>
  )
}

const EMPTY_ACTIVITY = { recording: [], motion: [], audio: [] } as const

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  toolbar: { flexDirection: 'row', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm },
  body: { flex: 1, minHeight: 0 },
  panel: { flex: 1 },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
